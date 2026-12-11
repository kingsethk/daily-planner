// POST /api/billing/checkout: starts a Progrex Plus subscription on Stripe's own
// payment page. Card details never touch Progrex.

const b = require('../_lib/billing');

module.exports = async function handler(req, res, deps = b) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return b.send(res, 405, { error: 'Method not allowed' }); }
  if (!b.configured()) return b.send(res, 503, { error: 'not_open' });
  try {
    const db = deps.dbClient();
    const user = await b.userFromRequest(req, db);
    if (!user) return b.send(res, 401, { error: 'signed_out' });
    const existing = await b.getSubscription(db, user.id);
    if (existing && b.PAID_STATUSES.includes(existing.status)) return b.send(res, 409, { error: 'already_plus' });

    const params = {
      mode: 'subscription',
      line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
      client_reference_id: user.id,
      metadata: { user_id: user.id },
      subscription_data: { metadata: { user_id: user.id } },
      success_url: `${b.SITE_URL}/?plus=welcome`,
      cancel_url: `${b.SITE_URL}/`,
    };
    if (existing && existing.stripe_customer_id) params.customer = existing.stripe_customer_id;
    else if (user.email) params.customer_email = user.email;
    const session = await deps.stripeClient().checkout.sessions.create(params);
    return b.send(res, 200, { url: session.url });
  } catch (e) {
    console.error('checkout failed:', e && e.message);
    return b.send(res, 500, { error: 'failed' });
  }
};
