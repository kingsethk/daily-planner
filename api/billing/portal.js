// POST /api/billing/portal: opens Stripe's page where a subscriber can cancel,
// change their card or see receipts.

const b = require('../_lib/billing');

module.exports = async function handler(req, res, deps = b) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return b.send(res, 405, { error: 'Method not allowed' }); }
  if (!b.configured()) return b.send(res, 503, { error: 'not_open' });
  try {
    const db = deps.dbClient();
    const user = await b.userFromRequest(req, db);
    if (!user) return b.send(res, 401, { error: 'signed_out' });
    const row = await b.getSubscription(db, user.id);
    if (!row || !row.stripe_customer_id) return b.send(res, 404, { error: 'no_subscription' });
    const session = await deps.stripeClient().billingPortal.sessions.create({ customer: row.stripe_customer_id, return_url: `${b.SITE_URL}/` });
    return b.send(res, 200, { url: session.url });
  } catch (e) {
    console.error('portal failed:', e && e.message);
    return b.send(res, 500, { error: 'failed' });
  }
};
