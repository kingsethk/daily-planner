// Run: node tests/admin.test.js  (no network)
const Module = require('module');
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' ' + JSON.stringify(x))); if (!c) fails++; };

// Fake Supabase for the endpoint
let fake = {};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === '@supabase/supabase-js') return { createClient: () => fake };
  return origLoad.call(this, req, ...rest);
};
const handler = require('../api/admin/stats');
const { summarize } = handler;

const now = Date.parse('2026-12-20T17:00:00Z'); // noon in New York
const iso = ms => new Date(ms).toISOString();
const users = [
  { id: 'a', email: 'a@x.test', created_at: iso(now - 40 * 864e5), email_confirmed_at: 'y', last_sign_in_at: iso(now - 3 * 864e5) },
  { id: 'b', email: 'b@x.test', created_at: iso(now - 2 * 864e5), email_confirmed_at: 'y' },
  { id: 'c', email: 'c@x.test', created_at: iso(now - 3600e3) },
  { id: 'd', email: 'd@x.test', created_at: iso(now - 10 * 864e5), email_confirmed_at: 'y' },
];
const activity = [
  { user_id: 'a', last_seen: iso(now - 2 * 60e3), days_active: 12 },
  { user_id: 'b', last_seen: iso(now - 3 * 3600e3), days_active: 2 },
  { user_id: 'd', last_seen: iso(now - 9 * 864e5), days_active: 1 },
];
const s = summarize(users, activity, now, 'America/New_York');
ok(s.accounts === 4 && s.confirmed === 3, 'counts accounts and confirmed ones', s);
ok(s.online === 1 && s.activeToday === 2 && s.active7 === 2 && s.active30 === 3, 'online, today, week and month', s);
ok(s.new7 === 2, 'new this week', s.new7);
ok(s.signups.length === 30 && s.signups[29].date === '2026-12-20' && s.signups[29].n === 1 && s.signups.find(d => d.date === '2026-12-18').n === 1, 'sign-ups per day in the owner\'s time zone', s.signups.slice(-3));
ok(s.signups.reduce((a, d) => a + d.n, 0) === 3, 'account older than 30 days left out of the chart');
ok(s.users[0].email === 'a@x.test' && s.users[0].online && s.users[3].email === 'c@x.test' && s.users[3].lastSeen === null, 'most recently active first, never-seen last', s.users.map(u => u.email));
ok(!JSON.stringify(s).match(/tasks|notes|journal/), 'no planner content in the account list');
ok(summarize(users, null, now, 'UTC').tracking === false, 'works before tracking starts');

// Endpoint: who can get the numbers
function res() { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, end(b) { r.body = JSON.parse(b); } }; return r; }
const q = (rows) => { const api = { select: () => api, eq: () => api, in: () => api, range: async () => ({ data: activity, error: null }), maybeSingle: async () => rows, then: r => Promise.resolve({ count: 5, error: null }).then(r) }; return api; };
process.env.SUPABASE_URL = 'https://x.test'; process.env.SUPABASE_SERVICE_KEY = 'k';
(async () => {
  const mk = (admin) => ({
    auth: { getUser: async t => ({ data: { user: t === 'good' ? { id: 'a' } : null } }), admin: { listUsers: async () => ({ data: { users }, error: null }) } },
    from: t => q(t === 'app_admins' ? admin : null),
  });
  let r = res(); fake = mk({ data: { user_id: 'a' }, error: null });
  await handler({ method: 'GET', headers: {}, query: {} }, r);
  ok(r.statusCode === 401, 'no sign-in: refused', r.statusCode);
  r = res(); await handler({ method: 'GET', headers: { authorization: 'Bearer bad' }, query: {} }, r);
  ok(r.statusCode === 401, 'fake token: refused', r.statusCode);
  r = res(); fake = mk({ data: null, error: null });
  await handler({ method: 'GET', headers: { authorization: 'Bearer good' }, query: {} }, r);
  ok(r.statusCode === 403 && r.body.error === 'not_owner' && !r.body.users, 'signed in but not the owner: refused, nothing leaked', r);
  r = res(); fake = mk({ data: null, error: { code: 'PGRST205', message: 'Could not find the table public.app_admins' } });
  await handler({ method: 'GET', headers: { authorization: 'Bearer good' }, query: {} }, r);
  ok(r.statusCode === 403 && r.body.error === 'not_set_up', 'before the database change: says so', r.body);
  r = res(); fake = mk({ data: { user_id: 'a' }, error: null });
  await handler({ method: 'GET', headers: { authorization: 'Bearer good' }, query: { tz: 'America/New_York' } }, r);
  ok(r.statusCode === 200 && r.body.accounts === 4 && r.body.totals.tasks === 5 && r.headers['Cache-Control'] === 'no-store', 'owner gets the numbers, never cached', r.body.totals);
  r = res(); await handler({ method: 'POST', headers: { authorization: 'Bearer good' }, query: {} }, r);
  ok(r.statusCode === 405, 'only GET', r.statusCode);
  process.exit(fails ? 1 : 0);
})();
