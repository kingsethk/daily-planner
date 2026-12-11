// Run: npm install && node tests/billing.test.js  (no network, no real keys)
process.env.SUPABASE_URL='https://x.test';process.env.SUPABASE_SERVICE_KEY='k';process.env.STRIPE_SECRET_KEY='sk_test_fake';process.env.STRIPE_PRICE_ID='price_1';process.env.STRIPE_WEBHOOK_SECRET='whsec_fake';
const { Readable } = require('stream');
const Stripe = require('stripe');
const checkout = require('../api/billing/checkout'), portal = require('../api/billing/portal'), webhook = require('../api/billing/webhook');
const b = require('../api/_lib/billing');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const res = () => ({ h: {}, setHeader(k, v) { this.h[k] = v; }, end(s) { this.body = JSON.parse(s); } });
let row = null, created = null, sub = null;
const db = {
  auth: { getUser: async t => (t === 'good' ? { data: { user: { id: 'u1', email: 'a@example.test' } } } : { data: {}, error: { message: 'bad' } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }), upsert: async r => { row = r; return {}; } }),
};
const real = new Stripe('sk_test_fake');
const deps = { dbClient: () => db, stripeClient: () => ({
  checkout: { sessions: { create: async p => { created = p; return { url: 'https://checkout.stripe.com/c/1' }; } } },
  billingPortal: { sessions: { create: async p => { created = p; return { url: 'https://billing.stripe.com/p/1' }; } } },
  subscriptions: { retrieve: async () => sub }, webhooks: real.webhooks }) };
const post = (token) => ({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {} });
const hook = (event, secret = 'whsec_fake') => { const s = JSON.stringify(event); const r = Readable.from([Buffer.from(s)]); r.method = 'POST'; r.headers = { 'stripe-signature': real.webhooks.generateTestHeaderString({ payload: s, secret }) }; return r; };
const mk = (id, status, extra) => ({ id, status, customer: 'cus_1', metadata: { user_id: 'u1' }, items: { data: [{ current_period_end: 1800000000 }] }, ...extra });
(async () => {
  let r = res(); await checkout({ method: 'GET', headers: {} }, r, deps); ok(r.statusCode === 405, 'checkout refuses GET');
  r = res(); await checkout(post(), r, deps); ok(r.statusCode === 401, 'checkout needs a sign-in');
  r = res(); await checkout(post('bad'), r, deps); ok(r.statusCode === 401, 'checkout refuses a bad token');
  r = res(); await checkout(post('good'), r, deps); ok(r.statusCode === 200 && created.subscription_data.metadata.user_id === 'u1' && created.line_items[0].price === 'price_1', 'checkout uses the server price and the signed-in user');
  r = res(); await portal(post('good'), r, deps); ok(r.statusCode === 404, 'portal without a subscription');
  sub = mk('sub_1', 'active');
  const ev = { id: 'e', object: 'event', type: 'checkout.session.completed', data: { object: { subscription: 'sub_1' } } };
  r = res(); await webhook(hook(ev, 'whsec_wrong'), r, deps); ok(r.statusCode === 400 && row === null, 'webhook with a forged signature changes nothing');
  r = res(); await webhook(hook(ev), r, deps); ok(r.statusCode === 200 && row.status === 'active' && row.current_period_end.startsWith('2027-01'), 'real webhook turns Plus on');
  r = res(); await checkout(post('good'), r, deps); ok(r.statusCode === 409, 'no second subscription while paid');
  r = res(); await portal(post('good'), r, deps); ok(r.statusCode === 200 && created.customer === 'cus_1', 'portal opens for the right customer');
  sub = mk('sub_0', 'canceled'); r = res(); await webhook(hook({ ...ev, type: 'customer.subscription.deleted', data: { object: { id: 'sub_0' } } }), r, deps); ok(row.stripe_subscription_id === 'sub_1' && row.status === 'active', 'an old subscription ending does not switch off the new one');
  sub = mk('sub_1', 'canceled'); r = res(); await webhook(hook({ ...ev, type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } }), r, deps); ok(row.status === 'canceled', 'canceling turns Plus off');
  sub = { ...mk('sub_9', 'active'), metadata: {} }; r = res(); await webhook(hook({ ...ev, data: { object: { subscription: 'sub_9' } } }), r, deps); ok(r.statusCode === 200 && row.stripe_subscription_id === 'sub_1', 'unrelated subscriptions are ignored');
  delete process.env.STRIPE_SECRET_KEY; r = res(); await checkout(post('good'), r, deps); ok(r.statusCode === 503 && r.body.error === 'not_open', 'says not open before setup');
  process.exit(fails ? 1 : 0);
})();
