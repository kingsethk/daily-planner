// GET /api/admin/stats: numbers for the owner dashboard (admin.html).
// Only accounts listed in the app_admins table get an answer. It returns
// account details and totals, never anyone's tasks, notes or journal.

const { createClient } = require('@supabase/supabase-js');

const ONLINE_MS = 5 * 60 * 1000;
const DAY_MS = 86400000;

function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

async function count(db, table, filter) {
  let q = db.from(table).select('*', { count: 'exact', head: true });
  if (filter) q = filter(q);
  const { count: n, error } = await q;
  return error ? null : n; // null: table not there yet
}

async function allUsers(db) {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    out.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return out;
}

async function allActivity(db) {
  const out = [];
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error } = await db.from('user_activity').select('user_id,first_seen,last_seen,days_active').range(from, from + 999);
    if (error) return null;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// Pure: turns raw rows into the dashboard numbers. Exported for tests.
function summarize(users, activity, now, tz) {
  const act = new Map((activity || []).map(a => [a.user_id, a]));
  const since = ms => now - ms;
  const seen = u => { const a = act.get(u.id); return a ? Date.parse(a.last_seen) : 0; };
  const dayOf = t => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  const today = dayOf(now);
  const signups = {};
  for (let i = 29; i >= 0; i--) signups[dayOf(now - i * DAY_MS)] = 0;
  users.forEach(u => { const d = dayOf(Date.parse(u.created_at)); if (d in signups) signups[d]++; });
  return {
    accounts: users.length,
    confirmed: users.filter(u => u.email_confirmed_at || u.confirmed_at).length,
    tracking: activity !== null,
    online: users.filter(u => seen(u) > since(ONLINE_MS)).length,
    activeToday: users.filter(u => seen(u) && dayOf(seen(u)) === today).length,
    active7: users.filter(u => seen(u) > since(7 * DAY_MS)).length,
    active30: users.filter(u => seen(u) > since(30 * DAY_MS)).length,
    new7: users.filter(u => Date.parse(u.created_at) > since(7 * DAY_MS)).length,
    signups: Object.entries(signups).map(([date, n]) => ({ date, n })),
    users: users.map(u => {
      const a = act.get(u.id);
      return {
        email: u.email || '(no email)',
        joined: u.created_at,
        lastSignIn: u.last_sign_in_at || null,
        lastSeen: a ? a.last_seen : null,
        daysActive: a ? a.days_active : 0,
        online: !!a && Date.parse(a.last_seen) > since(ONLINE_MS),
        confirmed: !!(u.email_confirmed_at || u.confirmed_at),
      };
    }).sort((x, y) => (Date.parse(y.lastSeen || 0) - Date.parse(x.lastSeen || 0)) || (Date.parse(y.joined) - Date.parse(x.joined))),
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return send(res, 405, { error: 'Method not allowed' }); }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return send(res, 503, { error: 'not_set_up' });
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  const { data: ud } = m ? await db.auth.getUser(m[1]) : { data: null };
  const user = ud && ud.user;
  if (!user) return send(res, 401, { error: 'signed_out' });
  const { data: admin, error: adminErr } = await db.from('app_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (adminErr) return send(res, 403, { error: /app_admins|PGRST205|42P01/.test(adminErr.code + adminErr.message) ? 'not_set_up' : 'not_owner' });
  if (!admin) return send(res, 403, { error: 'not_owner' });

  try {
    const tz = /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(String(req.query && req.query.tz || '')) ? req.query.tz : 'America/New_York';
    let zone = tz; try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch (e) { zone = 'America/New_York'; }
    const [users, activity] = await Promise.all([allUsers(db), allActivity(db)]);
    const totals = {};
    const [tasks, notes, journal, goals, groups, imports, plus] = await Promise.all([
      count(db, 'tasks'), count(db, 'notes'), count(db, 'journal'), count(db, 'goals'), count(db, 'groups'),
      count(db, 'calendar_imports'), count(db, 'subscriptions', q => q.in('status', ['active', 'trialing'])),
    ]);
    Object.assign(totals, { tasks, notes, journal, goals, groups, imports, plus });
    return send(res, 200, { ...summarize(users, activity, Date.now(), zone), totals, generated: new Date().toISOString() });
  } catch (e) {
    console.error('admin stats failed:', e && e.message);
    return send(res, 500, { error: 'failed' });
  }
};
module.exports.summarize = summarize;
