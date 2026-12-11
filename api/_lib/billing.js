// Shared helpers for the Progrex Plus subscription endpoints.
// Every secret is read from the server's environment variables; none of them
// is ever sent to the browser or stored in this repository.

const { createClient } = require('@supabase/supabase-js');

const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_ID'];
const SITE_URL = (process.env.SITE_URL || 'https://progrexdaily.vercel.app').replace(/\/$/, '');
// past_due: a renewal failed and Stripe is still retrying the card.
const PAID_STATUSES = ['active', 'trialing', 'past_due'];

function configured(extra = []) {
  return [...REQUIRED, ...extra].every(k => !!process.env[k]);
}

function stripeClient() {
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function dbClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

// The signed-in person, checked with Supabase. The user id never comes from the
// request body, so nobody can act on someone else's subscription.
async function userFromRequest(req, db) {
  const m = /^Bearer\s+(\S+)$/i.exec((req.headers && req.headers.authorization) || '');
  if (!m) return null;
  const { data, error } = await db.auth.getUser(m[1]);
  return error ? null : (data && data.user) || null;
}

async function getSubscription(db, userId) {
  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// Stripe subscription -> database row. Newer Stripe API versions keep the period
// end on the subscription's item instead of on the subscription.
function subscriptionRow(sub, userId) {
  const item = sub.items && sub.items.data && sub.items.data[0];
  const end = sub.current_period_end || (item && item.current_period_end) || null;
  return {
    user_id: userId,
    status: sub.status,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    current_period_end: end ? new Date(end * 1000).toISOString() : null,
    cancel_at_period_end: !!(sub.cancel_at_period_end || sub.cancel_at),
    updated_at: new Date().toISOString(),
  };
}

// An old, ended subscription must not replace a newer one that is still paid.
function shouldStore(existing, row) {
  if (!existing || !existing.stripe_subscription_id) return true;
  if (existing.stripe_subscription_id === row.stripe_subscription_id) return true;
  return PAID_STATUSES.includes(row.status) || !PAID_STATUSES.includes(existing.status);
}

module.exports = { configured, stripeClient, dbClient, send, userFromRequest, getSubscription, subscriptionRow, shouldStore, PAID_STATUSES, SITE_URL };
