// Run: node tests/imports.test.js  (no network)
const { eventsInRange } = require('../api/_lib/ics-read');
const { normalizeUrl, isPrivateIp } = require('../api/_lib/safe-fetch');
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' ' + JSON.stringify(extra))); if (!c) fails++; };
const cal = body => 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n' + body.trim().split('\n').map(s => s.trimEnd()).join('\r\n') + '\r\nEND:VCALENDAR\r\n';

// Canvas: due 11:59 PM Eastern is written in UTC; an all-day item; folded long lines
const canvas = cal(`
BEGIN:VEVENT
DTSTART:20261216T045900Z
DTEND:20261216T045900Z
SUMMARY:Essay 1: Personal Narrative [ENG 1101-
 04]
UID:event-assignment-12345
URL;VALUE=URI:https://school.instructure.com/courses/1/assignments/12345
DESCRIPTION:Write 3 pages\\, double spaced.\\nSubmit as PDF.
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261218
SUMMARY:Final exam week
UID:event-calendar-event-9
END:VEVENT`);
let ev = eventsInRange(canvas, 'America/New_York', '2026-12-01', '2027-01-31');
ok(ev.length === 2, 'Canvas: two events', ev);
ok(ev[0].title === 'Essay 1: Personal Narrative [ENG 1101-04]' && ev[0].date === '2026-12-15' && ev[0].time === '23:59', 'Canvas: due 11:59 PM on the right local day', ev[0]);
ok(ev[0].description.includes('Write 3 pages, double spaced.\nSubmit as PDF.') && ev[0].description.includes('https://school.instructure.com/courses/1/assignments/12345'), 'Canvas: description and assignment link', ev[0].description);
ok(ev[1].date === '2026-12-18' && ev[1].time === null, 'all-day event has no time', ev[1]);
ev = eventsInRange(canvas, 'America/Los_Angeles', '2026-12-01', '2027-01-31');
ok(ev[0].date === '2026-12-15' && ev[0].time === '20:59', 'shown in the reader\'s own time zone', ev[0]);

// Google: weekly class with a skipped day and one moved meeting
const google = cal(`
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261207T090000
DTEND;TZID=America/New_York:20261207T101500
RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T235959Z
EXDATE;TZID=America/New_York:20261216T090000
SUMMARY:Chemistry lecture
LOCATION:Room 204
UID:abc123@google.com
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Reminder
TRIGGER:-PT10M
END:VALARM
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261214T130000
RECURRENCE-ID;TZID=America/New_York:20261214T090000
SUMMARY:Chemistry lecture (moved)
UID:abc123@google.com
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261221T090000
RECURRENCE-ID;TZID=America/New_York:20261221T090000
STATUS:CANCELLED
SUMMARY:Chemistry lecture
UID:abc123@google.com
END:VEVENT`);
ev = eventsInRange(google, 'America/New_York', '2026-12-01', '2027-01-31');
const days = ev.map(e => e.date + ' ' + e.time);
ok(JSON.stringify(days) === JSON.stringify(['2026-12-07 09:00', '2026-12-09 09:00', '2026-12-14 13:00', '2026-12-23 09:00', '2026-12-28 09:00', '2026-12-30 09:00']), 'Google: weekly repeat, skipped day, moved and cancelled meetings', days);
ok(ev[2].title === 'Chemistry lecture (moved)' && ev[0].description.includes('Where: Room 204') && !ev[0].description.includes('Reminder'), 'moved meeting keeps its own title; alarms ignored', ev[2]);
ok(new Set(ev.map(e => e.key)).size === ev.length, 'every meeting has its own key');

// Outlook: Windows time zone name, monthly "2nd Tuesday", count limit
const outlook = cal(`
BEGIN:VEVENT
DTSTART;TZID="Pacific Standard Time":20261110T150000
RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=4
SUMMARY:Club meeting
UID:040000008200E00074C5B7101A82E008
END:VEVENT`);
ev = eventsInRange(outlook, 'America/New_York', '2026-11-01', '2027-06-30');
ok(JSON.stringify(ev.map(e => e.date + ' ' + e.time)) === JSON.stringify(['2026-11-10 18:00', '2026-12-08 18:00', '2027-01-12 18:00', '2027-02-09 18:00']), 'Outlook: Windows zone and 2nd Tuesday monthly', ev.map(e => e.date + ' ' + e.time));

// Daylight saving: 9 AM New York stays 9 AM across the March change
const dst = cal(`
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20270305T090000
RRULE:FREQ=DAILY;COUNT=4
SUMMARY:Run
UID:dst
END:VEVENT`);
ok(eventsInRange(dst, 'America/New_York', '2027-03-01', '2027-03-31').every(e => e.time === '09:00'), 'daylight saving change keeps the same local time');
ok(eventsInRange(cal('BEGIN:VEVENT\nDTSTART:20261201T100000Z\nRRULE:FREQ=DAILY\nUID:x\nSUMMARY:x\nEND:VEVENT'), 'UTC', '2026-12-01', '2027-04-30').length === 151, 'endless repeats stop at the window');
ok(eventsInRange('garbage', 'UTC', '2026-01-01', '2027-01-01').length === 0, 'nonsense gives no events');

// Links
ok(normalizeUrl('webcal://p123-caldav.icloud.com/published/2/abc').href === 'https://p123-caldav.icloud.com/published/2/abc', 'webcal links become https');
ok(!normalizeUrl('http://example.com/a.ics') && !normalizeUrl('https://127.0.0.1/a.ics') && !normalizeUrl('https://user:pw@example.com/a') && !normalizeUrl('https://example.com:8080/a') && !normalizeUrl('file:///etc/passwd'), 'plain http, IPs, passwords, odd ports and files refused');
ok(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0'].every(isPrivateIp) && !isPrivateIp('8.8.8.8') && !isPrivateIp('2607:f8b0::1'), 'private addresses blocked, public allowed');

// Syncing: changed, new, deleted and done
const { syncOne, taskId } = require('../api/imports');
const sf = require('../api/_lib/safe-fetch');
(async () => {
  let feed = canvas; sf.fetchCalendarText = async () => feed;
  delete require.cache[require.resolve('../api/imports')];
  const { syncOne } = require('../api/imports');
  const tasks = new Map(); let imp = { id: 'imp1', url: 'https://x.test/a.ics', cat_id: 'cat1', items: {} };
  const q = (table) => {
    const st = { table, filters: {} };
    const api = {
      upsert: async rows => { rows.forEach(r => tasks.set(r.id, { done: false, ...(tasks.get(r.id) || {}), ...r })); return {}; },
      delete: () => { st.del = true; return api; },
      update: v => { st.upd = v; return api; },
      in: (k, v) => { st.in = v; return api; },
      eq: (k, v) => { st.filters[k] = v; return api; },
      then: (r) => { if (st.del) st.in.forEach(id => { const t = tasks.get(id); if (t && t.user_id === st.filters.user_id && t.done === st.filters.done) tasks.delete(id); }); if (st.upd) imp = { ...imp, ...st.upd }; return Promise.resolve({}).then(r); },
    };
    return api;
  };
  const db = { from: q };
  const now = new Date(); const fmt = d => d.toISOString().slice(0, 10).replace(/-/g, '');
  const day = n => fmt(new Date(now.getTime() + n * 86400000));
  feed = cal(`BEGIN:VEVENT\nDTSTART;VALUE=DATE:${day(3)}\nSUMMARY:Lab report\nUID:a1\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:${day(5)}\nSUMMARY:Quiz\nUID:a2\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:${day(6)}\nSUMMARY:Reading\nUID:a3\nEND:VEVENT`);
  let r = await syncOne(db, 'u1', imp, 'UTC');
  ok(r.events === 3 && tasks.size === 3 && [...tasks.values()].every(t => t.cat === 'cat1' && t.user_id === 'u1'), 'first sync adds each event as a task', r);
  ok(r.added === 3 && r.sample[0].title === 'Lab report', 'first sync reports the new tasks for the popup', r);
  const id1 = taskId('imp1', 'a1'), id2 = taskId('imp1', 'a2'), id3 = taskId('imp1', 'a3');
  tasks.get(id1).priority = 'high'; tasks.get(id3).done = true;
  r = await syncOne(db, 'u1', imp, 'UTC');
  ok(r.changed === 0 && tasks.get(id1).priority === 'high', 'syncing again changes nothing and keeps your edits', r);
  feed = cal(`BEGIN:VEVENT\nDTSTART;VALUE=DATE:${day(4)}\nSUMMARY:Lab report (new date)\nUID:a1\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:${day(8)}\nSUMMARY:Project\nUID:a4\nEND:VEVENT`);
  r = await syncOne(db, 'u1', imp, 'UTC');
  ok(r.added === 1 && r.sample[0].title === 'Project', 'later sync reports only the brand new one, not the moved one', r);
  const t1 = tasks.get(id1);
  ok(t1.text === 'Lab report (new date)' && t1.date === new Date(now.getTime() + 4 * 86400000).toISOString().slice(0, 10) && !t1.done, 'a moved assignment moves its task', t1);
  ok(!tasks.has(id2) && tasks.has(id3) && tasks.has(taskId('imp1', 'a4')), 'deleted assignment removed, finished one kept, new one added', [...tasks.keys()]);
  const keep = feed;
  feed = feed.replace('END:VCALENDAR', `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${day(119)}\r\nSUMMARY:Far class\r\nUID:far\r\nEND:VEVENT\r\nEND:VCALENDAR`);
  imp.last_synced = new Date(now.getTime() - 5 * 86400000).toISOString();
  r = await syncOne(db, 'u1', imp, 'UTC');
  ok(r.changed === 1 && r.added === 0, 'a repeat sliding into view months away is added quietly', r);
  feed = keep; await syncOne(db, 'u1', imp, 'UTC');
  sf.fetchCalendarText = async () => { throw Object.assign(new Error('x'), { code: 'STATUS' }); };
  delete require.cache[require.resolve('../api/imports')];
  r = await require('../api/imports').syncOne(db, 'u1', imp, 'UTC');
  ok(r.error && tasks.size === 3, 'a broken link reports an error and deletes nothing', r);
  process.exit(fails ? 1 : 0);
})();
