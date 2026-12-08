// api/_lib/ical.js
// Pure iCalendar (RFC 5545) feed builder for Progrex tasks.
// No I/O here, so it can be unit-tested with plain Node.
//
// Time zone choice: Progrex stores task dates/times as local wall-clock strings
// ("2026-12-07", "14:30") with no zone. Timed events are therefore emitted as
// RFC 5545 "floating" times (no Z, no TZID), which calendar apps show at the
// same wall-clock time in the viewer's zone. X-WR-TIMEZONE is kept as a hint
// for Google/Apple. Timed tasks have no duration in Progrex, so each gets a
// default 30-minute block.

const CRLF = '\r\n';
const DEFAULT_DURATION_MIN = 30;
const CAL_TIMEZONE = 'America/New_York';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

const pad = (n) => String(n).padStart(2, '0');

// Returns {y,m,d} if the string is a real calendar date, else null.
function parseDate(s) {
  if (typeof s !== 'string') return null;
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

function parseTime(s) {
  if (typeof s !== 'string') return null;
  const m = TIME_RE.exec(s.trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return { h, mi };
}

// Date arithmetic done in UTC so DST never shifts the wall-clock values.
function fmtDate(y, m, d) { return `${y}${pad(m)}${pad(d)}`; }
function addDays({ y, m, d }, n) {
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
function fmtFloating(date, h, mi, addMin = 0) {
  const dt = new Date(Date.UTC(date.y, date.m - 1, date.d, h, mi + addMin));
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}` +
    `T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00`;
}
function fmtUtcStamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// TEXT escaping per RFC 5545 §3.3.11.
function escapeText(str) {
  return String(str == null ? '' : str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// Fold to at most 75 octets per physical line (RFC 5545 §3.1), never
// splitting a UTF-8 multibyte sequence (iterates by code point).
function foldLine(line) {
  const out = [];
  let cur = '';
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (curBytes + b > limit) {
      out.push(cur);
      cur = '';
      curBytes = 0;
      limit = 74; // continuation lines start with one space
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join(CRLF + ' ');
}

function uidFor(task, dateStr) {
  const id = String(task.id || '').replace(/[^A-Za-z0-9-]/g, '');
  return `${id || 'task'}-${dateStr.replace(/-/g, '')}@progrex.app`;
}

// Built-in category ids from the app (js/app.js BUILTIN_CATS) and their labels.
const BUILTIN_CATEGORY_LABELS = { work: 'Work', personal: 'Personal', health: 'Health', finance: 'Finance' };

function categoryLabel(cat, labels) {
  if (!cat || cat === 'none') return null;
  const key = String(cat);
  if (labels && Object.prototype.hasOwnProperty.call(labels, key)) return labels[key] || null;
  return BUILTIN_CATEGORY_LABELS[key] || null; // unknown ids are omitted
}

function eventLines(task, stamp, labels) {
  const date = parseDate(task.date);
  if (!date) return null;
  const time = parseTime(task.time);
  const lines = ['BEGIN:VEVENT', `UID:${uidFor(task, task.date)}`, `DTSTAMP:${stamp}`];
  if (time) {
    lines.push(`DTSTART:${fmtFloating(date, time.h, time.mi)}`);
    lines.push(`DTEND:${fmtFloating(date, time.h, time.mi, DEFAULT_DURATION_MIN)}`);
  } else {
    const next = addDays(date, 1);
    lines.push(`DTSTART;VALUE=DATE:${fmtDate(date.y, date.m, date.d)}`);
    lines.push(`DTEND;VALUE=DATE:${fmtDate(next.y, next.m, next.d)}`);
    lines.push('TRANSP:TRANSPARENT');
  }
  const summary = (task.done ? '✓ ' : '') + (task.text || 'Untitled task');
  lines.push(`SUMMARY:${escapeText(summary)}`);
  lines.push('STATUS:CONFIRMED');
  const label = categoryLabel(task.cat, labels);
  if (label) lines.push(`CATEGORIES:${escapeText(label)}`);
  lines.push('END:VEVENT');
  return lines;
}

// tasks: rows from the `tasks` table ({id, date, time, text, done, cat, ...})
// now:   Date used for DTSTAMP (injected for testability)
// categoryLabels: optional { [customCategoryId]: label } for the user's own
//   categories; built-in ids (work, personal, ...) are always known.
function buildCalendar(tasks, now = new Date(), categoryLabels = {}) {
  const stamp = fmtUtcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Progrex//Progrex Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Progrex',
    `X-WR-TIMEZONE:${CAL_TIMEZONE}`,
    'X-WR-CALDESC:Tasks from Progrex daily planner',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const task of tasks || []) {
    const ev = task && eventLines(task, stamp, categoryLabels);
    if (ev) lines.push(...ev);
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

module.exports = { buildCalendar, escapeText, foldLine, parseDate, parseTime, categoryLabel };
