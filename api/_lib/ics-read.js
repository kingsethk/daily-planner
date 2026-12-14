// Reads iCalendar (.ics) files from Canvas, Google Calendar, Outlook and others
// and turns them into a list of events on dates in the reader's time zone.
// Handles all-day and timed events, time zones, simple repeating events
// (daily, weekly, monthly, yearly), skipped dates and moved instances.

const MAX_INSTANCES = 3000; // safety stop while expanding repeats

// Outlook writes Windows time zone names; map the common ones.
const WINDOWS_TZ = {
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix',
  'Pacific Standard Time': 'America/Los_Angeles', 'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu', 'Atlantic Standard Time': 'America/Halifax',
  'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest',
  'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo', 'AUS Eastern Standard Time': 'Australia/Sydney',
  'UTC': 'UTC', 'Coordinated Universal Time': 'UTC',
};

function validZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
}
function zoneOf(tzid, fallback) {
  if (!tzid) return fallback;
  const t = String(tzid).replace(/^\/+/, '').replace(/^"|"$/g, '');
  if (WINDOWS_TZ[t]) return WINDOWS_TZ[t];
  return validZone(t) ? t : fallback;
}

// Wall-clock parts of a UTC instant in a time zone
const _fmts = {};
function partsIn(ms, tz) {
  const f = _fmts[tz] || (_fmts[tz] = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }));
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
// UTC instant of a wall-clock time in a time zone
function wallToUtc(w, tz) {
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h || 0, w.mi || 0, w.s || 0);
  let t = guess;
  for (let i = 0; i < 3; i++) {
    const p = partsIn(t, tz);
    const diff = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - guess;
    if (!diff) break;
    t -= diff;
  }
  return t;
}

// ── Parsing ──────────────────────────────────────────────────────────────────
function unfold(text) { return String(text).replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, ''); }
function unescape(v) { return v.replace(/\\([nN])/g, '\n').replace(/\\([,;\\])/g, '$1'); }

function parseLine(line) {
  // NAME;PARAM=VALUE;PARAM="VA:LUE":value
  let i = 0, inQ = false;
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') inQ = !inQ; else if (c === ':' && !inQ) break; }
  const head = line.slice(0, i), value = line.slice(i + 1);
  const segs = head.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const params = {};
  segs.slice(1).forEach(s => { const k = s.indexOf('='); if (k > 0) params[s.slice(0, k).toUpperCase()] = s.slice(k + 1).replace(/^"|"$/g, ''); });
  return { name: segs[0].toUpperCase(), params, value };
}

// A date or date-time value -> { allDay, y, mo, d, h, mi, s, utc, tz }
function parseDateValue(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  const v = { y: +m[1], mo: +m[2], d: +m[3] };
  if (!m[4] || params.VALUE === 'DATE') return { ...v, allDay: true };
  return { ...v, h: +m[4], mi: +m[5], s: +(m[6] || 0), allDay: false, utc: !!m[7], tzid: params.TZID || null };
}

function parseEvents(text) {
  const lines = unfold(text).split('\n');
  const events = [];
  let cur = null, depth = 0;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line) continue;
    const up = line.toUpperCase();
    if (up === 'BEGIN:VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (!cur) continue;
    if (up.startsWith('BEGIN:')) { depth++; continue; } // VALARM etc.
    if (up.startsWith('END:') && depth > 0) { depth--; continue; }
    if (up === 'END:VEVENT') { if (cur.start) events.push(cur); cur = null; continue; }
    if (depth > 0) continue;
    const { name, params, value } = parseLine(line);
    switch (name) {
      case 'UID': cur.uid = value.trim(); break;
      case 'SUMMARY': cur.summary = unescape(value).trim(); break;
      case 'DESCRIPTION': cur.description = unescape(value).trim(); break;
      case 'URL': cur.url = value.trim(); break;
      case 'LOCATION': cur.location = unescape(value).trim(); break;
      case 'STATUS': cur.status = value.trim().toUpperCase(); break;
      case 'DTSTART': cur.start = parseDateValue(value, params); break;
      case 'RRULE': cur.rrule = value.trim(); break;
      case 'RECURRENCE-ID': cur.recurrenceId = parseDateValue(value, params); break;
      case 'EXDATE': value.split(',').forEach(x => { const d = parseDateValue(x, params); if (d) cur.exdates.push(d); }); break;
    }
  }
  return events;
}

// ── Repeats ──────────────────────────────────────────────────────────────────
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dayKey = (y, mo, d) => `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function addDays(w, n) { const t = new Date(Date.UTC(w.y, w.mo - 1, w.d + n)); return { ...w, y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; }
function weekday(w) { return new Date(Date.UTC(w.y, w.mo - 1, w.d)).getUTCDay(); }
function daysInMonth(y, mo) { return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }
function cmpDay(a, b) { return (a.y - b.y) || (a.mo - b.mo) || (a.d - b.d); }

function parseRule(s) {
  const r = {};
  s.split(';').forEach(p => { const [k, v] = p.split('='); if (k && v) r[k.toUpperCase()] = v.toUpperCase(); });
  return r;
}

// Every start (as wall-clock parts in the event's own zone) of a repeating event,
// stopping once past `endUtc`. Unsupported rules give just the first one.
function expandStarts(ev, zone, endUtc) {
  const first = ev.start;
  if (!ev.rrule) return [first];
  const r = parseRule(ev.rrule);
  const freq = r.FREQ, interval = Math.max(1, parseInt(r.INTERVAL || '1', 10) || 1);
  const count = r.COUNT ? parseInt(r.COUNT, 10) : Infinity;
  let until = Infinity;
  if (r.UNTIL) { const u = parseDateValue(r.UNTIL, {}); if (u) until = u.allDay ? Date.UTC(u.y, u.mo - 1, u.d, 23, 59, 59) : (u.utc ? Date.UTC(u.y, u.mo - 1, u.d, u.h, u.mi, u.s) : wallToUtc(u, zone)); }
  const byDay = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); return m ? { n: m[1] ? parseInt(m[1], 10) : 0, wd: DAY_CODES.indexOf(m[2]) } : null; }).filter(Boolean);
  const byMonthDay = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number).filter(n => n && Math.abs(n) <= 31);
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq) || r.BYSETPOS || r.BYHOUR || r.BYWEEKNO) return [first];

  const out = [];
  const instantOf = w => (w.allDay ? Date.UTC(w.y, w.mo - 1, w.d) : (w.utc ? Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) : wallToUtc(w, zone)));
  const push = w => {
    if (cmpDay(w, first) < 0) return true;
    const t = instantOf(w);
    if (t > until || out.length >= count || t > endUtc || out.length >= MAX_INSTANCES) return false;
    out.push(w); return true;
  };
  let guard = 0;
  if (freq === 'DAILY') {
    for (let w = first; guard++ < MAX_INSTANCES * 2; w = addDays(w, interval)) if (!push(w)) break;
  } else if (freq === 'WEEKLY') {
    const days = byDay.length ? byDay.map(b => b.wd).sort((a, b) => a - b) : [weekday(first)];
    let weekStart = addDays(first, -weekday(first));
    outer: for (; guard++ < MAX_INSTANCES; weekStart = addDays(weekStart, 7 * interval)) {
      for (const wd of days) if (!push(addDays(weekStart, wd))) break outer;
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    let y = first.y, mo = first.mo;
    outer2: for (; guard++ < MAX_INSTANCES; ) {
      const dim = daysInMonth(y, mo), list = [];
      if (byDay.length && (freq === 'MONTHLY' || r.BYMONTH)) {
        for (const b of byDay) {
          const all = [];
          for (let d = 1; d <= dim; d++) if (weekday({ y, mo, d }) === b.wd) all.push(d);
          if (!b.n) list.push(...all); else { const d = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (d) list.push(d); }
        }
      } else if (byMonthDay.length) {
        byMonthDay.forEach(n => { const d = n > 0 ? n : dim + n + 1; if (d >= 1 && d <= dim) list.push(d); });
      } else if (first.d <= dim) list.push(first.d);
      const okMonth = freq === 'MONTHLY' || mo === (r.BYMONTH ? parseInt(r.BYMONTH, 10) : first.mo);
      if (okMonth) for (const d of [...new Set(list)].sort((a, b) => a - b)) if (!push({ ...first, y, mo, d })) break outer2;
      if (freq === 'MONTHLY') { mo += interval; while (mo > 12) { mo -= 12; y++; } }
      else { if (r.BYMONTH) { mo++; if (mo > 12) { mo = 1; y += interval; } } else y += interval; }
      if (y > first.y + 50) break;
    }
  }
  return out;
}

// ── Public ───────────────────────────────────────────────────────────────────
// Events between fromKey and toKey (YYYY-MM-DD, in `tz`), one per occurrence:
// { key, title, date, time (HH:MM or null), description, url }
function eventsInRange(text, tz, fromKey, toKey) {
  const userTz = validZone(tz) ? tz : 'UTC';
  const all = parseEvents(text);
  const endUtc = Date.parse(toKey + 'T00:00:00Z') + 2 * 86400000;
  const overrides = new Map(); // uid|original start -> replacement event
  all.filter(e => e.recurrenceId && e.uid).forEach(e => overrides.set(e.uid + '|' + stamp(e.recurrenceId), e));
  const out = [];
  for (const ev of all) {
    if (ev.recurrenceId) continue; // handled through its parent
    const zone = zoneOf(ev.start.tzid, userTz);
    const ex = new Set(ev.exdates.map(stamp));
    for (const s of expandStarts(ev, zone, endUtc)) {
      const st = stamp(s);
      if (ex.has(st)) continue;
      const inst = overrides.get((ev.uid || '') + '|' + st) || ev;
      if (inst.status === 'CANCELLED') continue;
      const start = inst === ev ? s : inst.start;
      const at = localOf(start, inst === ev ? zone : zoneOf(inst.start.tzid, userTz), userTz);
      if (at.date < fromKey || at.date > toKey) continue;
      out.push({
        key: (ev.uid || ev.summary || 'event') + (ev.rrule ? '|' + st : ''),
        title: (inst.summary || 'Untitled event').slice(0, 300),
        date: at.date, time: at.time,
        description: [inst.description, inst.location ? 'Where: ' + inst.location : '', inst.url && !String(inst.description || '').includes(inst.url) ? inst.url : '']
          .filter(Boolean).join('\n\n').slice(0, 2000),
      });
    }
  }
  return out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}
function stamp(w) { return dayKey(w.y, w.mo, w.d) + (w.allDay ? '' : `T${w.h}:${w.mi}`); }
function localOf(w, zone, userTz) {
  if (w.allDay) return { date: dayKey(w.y, w.mo, w.d), time: null };
  const t = w.utc ? Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) : wallToUtc(w, zone);
  const p = partsIn(t, userTz);
  return { date: dayKey(p.y, p.mo, p.d), time: `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}` };
}
function looksLikeCalendar(text) { return /BEGIN:VCALENDAR/i.test(String(text).slice(0, 2000)); }

module.exports = { eventsInRange, parseEvents, looksLikeCalendar, wallToUtc, partsIn };
