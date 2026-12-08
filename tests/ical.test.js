// Run with: node tests/ical.test.js
// Optional deep check: set ICALJS_PATH to an installed ical.js package to also
// parse the output with a real iCalendar parser.
const assert = require('assert');
const path = require('path');
const { buildCalendar, foldLine, escapeText } = require('../api/_lib/ical');

const NOW = new Date(Date.UTC(2026, 11, 7, 12, 0, 0));
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}
const physicalLines = (s) => s.split('\r\n').slice(0, -1);
const unfold = (s) => s.replace(/\r\n /g, '');

const TASKS = [
  { id: '11111111-1111-1111-1111-111111111111', date: '2026-12-31', time: null, text: 'All day task', done: false, cat: 'none' },
  { id: '22222222-2222-2222-2222-222222222222', date: '2026-12-07', time: '23:45', text: 'Late meeting', done: false, cat: 'work' },
  { id: '33333333-3333-3333-3333-333333333333', date: '2026-12-08', time: '09:00', text: 'Finished thing', done: true, cat: 'personal' },
  { id: '44444444-4444-4444-4444-444444444444', date: '2026-12-09', time: null,
    text: 'Emoji 🎉🎉🎉 and commas, semicolons; backslash \\ newline\nsecond line ' + 'é'.repeat(60) + ' ' + '🚀'.repeat(30), done: false, cat: 'none' },
  { id: '55555555-5555-5555-5555-555555555555', date: '2026-02-30', time: null, text: 'Bad date', done: false },
  { id: '66666666-6666-6666-6666-666666666666', date: 'not-a-date', time: '10:00', text: 'Bad date 2', done: false },
];
const out = buildCalendar(TASKS, NOW);
const flat = unfold(out);

test('empty list is a valid calendar', () => {
  const e = buildCalendar([], NOW);
  assert.ok(e.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(e.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!e.includes('BEGIN:VEVENT'));
  assert.ok(e.includes('X-WR-CALNAME:Progrex\r\n'));
  assert.ok(e.includes('REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n'));
  assert.ok(e.includes('X-PUBLISHED-TTL:PT1H\r\n'));
  assert.strictEqual(buildCalendar(null, NOW), e);
});

test('every line ends in CRLF, including the last; no bare LF', () => {
  assert.ok(out.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(out));
});

test('no physical line exceeds 75 octets', () => {
  for (const l of physicalLines(out)) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, `${Buffer.byteLength(l)}: ${l}`);
});

test('folding never splits a multibyte character', () => {
  const line = 'SUMMARY:' + '🚀'.repeat(40) + 'é'.repeat(40);
  const folded = foldLine(line);
  assert.ok(!folded.includes('�'));
  assert.strictEqual(folded.replace(/\r\n /g, ''), line);
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
  // round-trips through bytes without corruption
  assert.strictEqual(Buffer.from(folded, 'utf8').toString('utf8'), folded);
});

test('all-day event ends the next day (year rollover)', () => {
  assert.ok(flat.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'));
});

test('timed event gets 30 minutes, floating time, crosses midnight', () => {
  assert.ok(flat.includes('DTSTART:20261207T234500\r\nDTEND:20261208T001500'));
  assert.ok(!/DTSTART:\d{8}T\d{6}Z/.test(flat));
});

test('done task: ✓ prefix, CONFIRMED, no VTODO-only properties', () => {
  assert.ok(flat.includes('SUMMARY:✓ Finished thing'));
  assert.ok(!flat.includes('NEEDS-ACTION'));
  assert.ok(!/STATUS:COMPLETED/.test(flat));
  assert.ok(!/^COMPLETED:/m.test(flat));
  const statuses = flat.match(/^STATUS:.*$/gm);
  assert.ok(statuses.every((s) => s === 'STATUS:CONFIRMED\r' || s === 'STATUS:CONFIRMED'));
});

test('text escaping per RFC 5545', () => {
  assert.strictEqual(escapeText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  assert.ok(flat.includes('commas\\, semicolons\\; backslash \\\\ newline\\nsecond line'));
});

test('categories only when set, shown by label', () => {
  assert.ok(flat.includes('CATEGORIES:Work'));
  assert.ok(flat.includes('CATEGORIES:Personal'));
  assert.ok(!flat.includes('CATEGORIES:work'));
  assert.strictEqual((flat.match(/^CATEGORIES:/gm) || []).length, 2);
});

test('custom category ids map to their labels; unknown ids are omitted', () => {
  const tasks = [
    { id: 'a', date: '2026-12-10', time: null, text: 'Custom', done: false, cat: 'c-123' },
    { id: 'b', date: '2026-12-10', time: null, text: 'Unknown', done: false, cat: 'c-999' },
  ];
  const out = buildCalendar(tasks, new Date(0), { 'c-123': 'Side, project' });
  assert.ok(out.includes('CATEGORIES:Side\\, project'));
  assert.strictEqual((out.match(/CATEGORIES:/g) || []).length, 1);
});

test('malformed dates are skipped', () => {
  assert.strictEqual((flat.match(/BEGIN:VEVENT/g) || []).length, 4);
  assert.ok(!flat.includes('Bad date'));
});

test('UIDs are stable and unique; no email in feed', () => {
  const uids = flat.match(/^UID:.*$/gm);
  assert.strictEqual(new Set(uids).size, uids.length);
  assert.strictEqual(buildCalendar(TASKS, new Date(0)).match(/^UID:.*$/gm).join(), uids.join());
  assert.ok(!flat.includes('@') || flat.match(/@/g).length === uids.length);
});

// Optional: parse with ical.js if available.
if (process.env.ICALJS_PATH) {
  test('ical.js parses the feed with the expected events', () => {
    const ICAL = require(path.resolve(process.env.ICALJS_PATH));
    const comp = new ICAL.Component(ICAL.parse(out));
    const events = comp.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
    assert.strictEqual(events.length, 4);
    const by = Object.fromEntries(events.map((e) => [e.uid.slice(0, 8), e]));
    const allDay = by['11111111'];
    assert.ok(allDay.startDate.isDate);
    assert.strictEqual(allDay.startDate.toString(), '2026-12-31');
    assert.strictEqual(allDay.endDate.toString(), '2027-01-01');
    const timed = by['22222222'];
    assert.strictEqual(timed.startDate.toString(), '2026-12-07T23:45:00');
    assert.strictEqual(timed.endDate.toString(), '2026-12-08T00:15:00');
    assert.strictEqual(timed.duration.toSeconds(), 1800);
    assert.strictEqual(by['33333333'].summary, '✓ Finished thing');
    const long = by['44444444'].summary;
    assert.ok(long.includes('commas, semicolons; backslash \\ newline\nsecond line'));
    assert.ok(long.endsWith('🚀'.repeat(30)));
    assert.strictEqual(comp.getFirstPropertyValue('x-wr-calname'), 'Progrex');
  });
}

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
