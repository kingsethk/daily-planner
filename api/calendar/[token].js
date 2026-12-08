// api/calendar/[token].js
// Vercel serverless function: serves a user's Progrex tasks as an iCalendar feed.
// URL: https://<your-domain>/api/calendar/<64-hex-char secret token>

const { createClient } = require('@supabase/supabase-js');
const { buildCalendar } = require('../_lib/ical');

const TOKEN_RE = /^[a-f0-9]{64}$/i;
const PAGE_SIZE = 1000;        // Supabase returns at most 1000 rows per request
const PAST_DAYS = 60;          // older tasks are left out of the feed
const MAX_PAGES = 50;          // safety stop (50,000 tasks)

// YYYY-MM-DD for N days before now (UTC). Task dates are YYYY-MM-DD strings,
// so a plain string comparison selects everything on or after it.
function sinceDate(now, days) {
  const d = new Date(now.getTime() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

async function fetchTasks(sb, userId, since) {
  const all = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await sb
      .from('tasks')
      .select('id, date, time, text, done, cat')
      .eq('user_id', userId)
      .gte('date', since)
      .order('date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { error };
    all.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { data: all };
}

function getToken(req) {
  let token = req.query && req.query.token;
  if (Array.isArray(token)) token = token[0];
  if (!token && req.url) {
    const m = /\/api\/calendar\/([^/?#]+)/.exec(req.url);
    if (m) token = decodeURIComponent(m[1]);
  }
  return typeof token === 'string' ? token.replace(/\.ics$/i, '') : '';
}

function sendText(req, res, status, body) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status);
  return req.method === 'HEAD' ? res.end() : res.send(body);
}

async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(req, res, 405, 'Method not allowed');
  }

  const token = getToken(req);
  // Reject anything that can't be a real token before touching the database.
  if (!TOKEN_RE.test(token)) {
    return sendText(req, res, 404, 'Invalid or expired calendar token');
  }

  // Service role key is read from server env only; it is never sent to the browser.
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return sendText(req, res, 500, 'Server configuration error');
  }

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: tokenRow, error: tokenErr } = await sb
    .from('calendar_tokens')
    .select('user_id')
    .eq('token', token.toLowerCase())
    .maybeSingle();

  if (tokenErr) return sendText(req, res, 500, 'Error looking up calendar token');
  if (!tokenRow) return sendText(req, res, 404, 'Invalid or expired calendar token');

  const now = new Date();
  const { data: tasks, error: tasksErr } = await fetchTasks(sb, tokenRow.user_id, sinceDate(now, PAST_DAYS));
  if (tasksErr) return sendText(req, res, 500, 'Error fetching tasks');

  // Labels for the user's own categories. If this lookup fails the feed still
  // works; custom categories are just left off the events.
  const categoryLabels = {};
  const { data: cats } = await sb.from('categories').select('id, label').eq('user_id', tokenRow.user_id);
  for (const c of cats || []) categoryLabels[c.id] = c.label;

  const ical = buildCalendar(tasks || [], now, categoryLabels);

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="progrex.ics"');
  // The URL contains a secret token, so shared caches must not store it.
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.status(200);
  return req.method === 'HEAD' ? res.end() : res.send(ical);
}

module.exports = handler;
module.exports.fetchTasks = fetchTasks;
module.exports.sinceDate = sinceDate;
