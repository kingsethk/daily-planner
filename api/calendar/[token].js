// api/calendar/[token].js
// Vercel serverless function: serves a user's Progrex tasks as an iCalendar feed.
// URL: https://<your-domain>/api/calendar/<64-hex-char secret token>

const { createClient } = require('@supabase/supabase-js');
const { buildCalendar } = require('../_lib/ical');

const TOKEN_RE = /^[a-f0-9]{64}$/i;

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

module.exports = async function handler(req, res) {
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

  const { data: tasks, error: tasksErr } = await sb
    .from('tasks')
    .select('id, date, time, text, done, cat')
    .eq('user_id', tokenRow.user_id)
    .order('date', { ascending: true });

  if (tasksErr) return sendText(req, res, 500, 'Error fetching tasks');

  const ical = buildCalendar(tasks || [], new Date());

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="progrex.ics"');
  // The URL contains a secret token, so shared caches must not store it.
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.status(200);
  return req.method === 'HEAD' ? res.end() : res.send(ical);
};
