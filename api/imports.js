// POST /api/imports: calendars brought INTO Progrex (Canvas, Google, Outlook...).
// Body: { action: 'add' | 'sync' | 'remove', tz, name, url, color, id }
// Each event becomes a task on its date. Syncing again updates changed events,
// adds new ones and removes ones that were deleted (unless already ticked off).

const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { fetchCalendarText, normalizeUrl } = require('./_lib/safe-fetch');
const { eventsInRange, looksLikeCalendar } = require('./_lib/ics-read');

const MAX_IMPORTS = 10;
const MAX_EVENTS = 500;     // per calendar, in the window below
const PAST_DAYS = 1;      // older items would all show as overdue, even ones already turned in
const FUTURE_DAYS = 120;
const COLORS = ['#5B7BC0', '#D9663A', '#4F7D62', '#C98A2E', '#B4537A', '#7A68B8', '#3E8A8A'];

function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 20000) return {}; chunks.push(Buffer.from(c)); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}
function dayIn(tz, offsetDays, from = Date.now()) {
  const d = new Date(from + offsetDays * 86400000);
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p; // YYYY-MM-DD
}
function validTz(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }
// Same calendar + same event -> same task id, on every sync and every device
function taskId(importId, key) {
  const h = crypto.createHash('sha256').update(importId + '\n' + key).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function hashOf(e) { return crypto.createHash('sha1').update([e.title, e.date, e.time || '', e.description].join('\u0001')).digest('hex').slice(0, 16); }

const ERRORS = {
  BAD_URL: 'That doesn’t look like a calendar link. It should start with https:// or webcal://.',
  STATUS: 'The calendar didn’t open. Check the link is right and still active.',
  TOO_BIG: 'That calendar is too big to import.',
  FETCH: 'Couldn’t reach that calendar. Try again in a minute.',
  NOT_ICS: 'That link isn’t a calendar file. Copy the calendar’s iCal or feed link (it usually ends in .ics).',
  OWN_FEED: 'That’s your own Progrex calendar link, so importing it would copy your tasks.',
};

async function syncOne(db, userId, imp, tz) {
  const from = dayIn(tz, -PAST_DAYS), to = dayIn(tz, FUTURE_DAYS), today = dayIn(tz, 0);
  let events;
  try {
    const text = await fetchCalendarText(imp.url);
    if (!looksLikeCalendar(text)) throw Object.assign(new Error('not ics'), { code: 'NOT_ICS' });
    events = eventsInRange(text, tz, from, to).slice(0, MAX_EVENTS);
  } catch (e) {
    const msg = ERRORS[e.code] || ERRORS.FETCH;
    await db.from('calendar_imports').update({ last_error: msg, last_synced: new Date().toISOString() }).eq('id', imp.id).eq('user_id', userId);
    return { id: imp.id, error: msg };
  }

  const old = imp.items && typeof imp.items === 'object' ? imp.items : {};
  const items = {}, upserts = [], added = [], seen = new Set();
  // New repeats keep sliding into the far end of the window every day. Those aren't
  // news, so only dates the last sync could already see count as "added".
  const lastSeen = imp.last_synced ? dayIn(tz, FUTURE_DAYS, Date.parse(imp.last_synced)) : to;
  for (const e of events) {
    if (seen.has(e.key)) continue; seen.add(e.key);
    const id = taskId(imp.id, e.key), h = hashOf(e);
    items[e.key] = { t: id, d: e.date, h };
    if (old[e.key] && old[e.key].h === h) continue; // unchanged: leave any edits alone
    if (!old[e.key] && e.date <= lastSeen) added.push({ title: e.title.slice(0, 120), date: e.date, time: e.time });
    upserts.push({ id, user_id: userId, date: e.date, text: e.title, time: e.time, description: e.description, cat: imp.cat_id || 'none', updated_at: new Date().toISOString() });
  }
  // Gone from the calendar: remove from Progrex, unless it was already done.
  // Events that just slid out of the window into the past are kept.
  const gone = Object.entries(old).filter(([k, v]) => !items[k] && v && v.d >= today).map(([, v]) => v.t);
  for (let i = 0; i < upserts.length; i += 200) {
    const { error } = await db.from('tasks').upsert(upserts.slice(i, i + 200), { onConflict: 'id' });
    if (error) throw error;
  }
  if (gone.length) await db.from('tasks').delete().in('id', gone).eq('user_id', userId).eq('done', false);
  await db.from('calendar_imports').update({ items, last_error: null, last_synced: new Date().toISOString() }).eq('id', imp.id).eq('user_id', userId);
  // Soonest first, with yesterday's leftovers last, so the popup shows what's coming up
  const coming = added.filter(a => a.date >= today).concat(added.filter(a => a.date < today));
  return { id: imp.id, name: imp.name, events: events.length, changed: upserts.length, removed: gone.length, added: added.length, sample: coming.slice(0, 4) };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Method not allowed' }); }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return send(res, 503, { error: 'Not set up' });
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  // Who is asking comes from their sign-in token, never from the request body.
  // Every query below is limited to that user's own rows.
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  const { data: ud } = m ? await db.auth.getUser(m[1]) : { data: null };
  const user = ud && ud.user;
  if (!user) return send(res, 401, { error: 'Please sign in again.' });

  const body = await readJson(req);
  const tz = validTz(body.tz) ? body.tz : 'UTC';
  try {
    if (body.action === 'add') {
      const name = String(body.name || '').trim().slice(0, 40) || 'Calendar';
      const u = normalizeUrl(body.url);
      if (!u) return send(res, 400, { error: ERRORS.BAD_URL });
      if (/\/api\/calendar\//.test(u.pathname) && /progrex/i.test(u.hostname)) return send(res, 400, { error: ERRORS.OWN_FEED });
      const { count } = await db.from('calendar_imports').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
      if ((count || 0) >= MAX_IMPORTS) return send(res, 400, { error: `You can import up to ${MAX_IMPORTS} calendars.` });
      // Check it works before saving anything
      try {
        const text = await fetchCalendarText(u);
        if (!looksLikeCalendar(text)) return send(res, 400, { error: ERRORS.NOT_ICS });
      } catch (e) { return send(res, 400, { error: ERRORS[e.code] || ERRORS.FETCH }); }
      const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : COLORS[(count || 0) % COLORS.length];
      // Its own category, so imported tasks are easy to spot and filter
      const { data: cat, error: catErr } = await db.from('categories').insert({ user_id: user.id, label: name, color }).select('id').single();
      if (catErr) throw catErr;
      const { data: imp, error } = await db.from('calendar_imports').insert({ user_id: user.id, name, url: u.toString(), color, cat_id: cat.id, items: {} }).select('*').single();
      if (error) throw error;
      const result = await syncOne(db, user.id, imp, tz);
      return send(res, 200, { import: { id: imp.id, name, color, cat_id: cat.id }, result });
    }
    if (body.action === 'sync') {
      let q = db.from('calendar_imports').select('*').eq('user_id', user.id);
      if (body.id) q = q.eq('id', body.id);
      const { data: list, error } = await q;
      if (error) throw error;
      const results = [];
      for (const imp of list || []) results.push(await syncOne(db, user.id, imp, tz));
      return send(res, 200, { results });
    }
    if (body.action === 'remove') {
      const { data: imp } = await db.from('calendar_imports').select('*').eq('id', body.id).eq('user_id', user.id).maybeSingle();
      if (!imp) return send(res, 404, { error: 'Already removed.' });
      const ids = Object.values(imp.items || {}).map(v => v && v.t).filter(Boolean);
      // Remove its tasks that aren't done yet; ticked-off ones stay in your history
      for (let i = 0; i < ids.length; i += 200) await db.from('tasks').delete().in('id', ids.slice(i, i + 200)).eq('user_id', user.id).eq('done', false);
      await db.from('calendar_imports').delete().eq('id', imp.id).eq('user_id', user.id);
      return send(res, 200, { removed: true, cat_id: imp.cat_id });
    }
    return send(res, 400, { error: 'Unknown action' });
  } catch (e) {
    console.error('imports failed:', e && e.message);
    return send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
};
module.exports.syncOne = syncOne;
module.exports.taskId = taskId;
