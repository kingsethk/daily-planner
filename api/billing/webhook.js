// POST /api/billing/webhook: Stripe calls this when a subscription starts, renews,
// fails or ends. It is the only thing that can turn Plus on or off.

const b = require('../_lib/billing');

const MAX_BODY = 1024 * 1024;
async function rawBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    const buf = Buffer.from(c);
    size += buf.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function handler(req, res, deps = b) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return b.send(res, 405, { error: 'Method not allowed' }); }
  if (!b.configured(['STRIPE_WEBHOOK_SECRET'])) return b.send(res, 503, { error: 'not_open' });
  const stripe = deps.stripeClient();
  let event;
  try {
    // Proves the call really came from Stripe. Needs the exact bytes Stripe sent.
    event = stripe.webhooks.constructEvent(await rawBody(req), req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return b.send(res, 400, { error: 'bad_signature' });
  }

  try {
    const obj = event.data.object;
    let subId = null;
    if (event.type === 'checkout.session.completed') subId = obj.subscription;
    else if (/^customer\.subscription\.(created|updated|deleted|paused|resumed)$/.test(event.type)) subId = obj.id;
    if (subId && typeof subId === 'object') subId = subId.id;
    if (!subId) return b.send(res, 200, { received: true });

    // Events can arrive late or out of order, so always store the current state.
    const sub = await stripe.subscriptions.retrieve(subId);
    const userId = (sub.metadata && sub.metadata.user_id) || null;
    if (!userId) return b.send(res, 200, { received: true, ignored: 'not a Progrex subscription' });

    const db = deps.dbClient();
    const row = b.subscriptionRow(sub, userId);
    if (b.shouldStore(await b.getSubscription(db, userId), row)) {
      const { error } = await db.from('subscriptions').upsert(row, { onConflict: 'user_id' });
      // The account was deleted: nothing to store, and retrying won't help
      if (error && error.code !== '23503') throw error;
    }
    return b.send(res, 200, { received: true });
  } catch (e) {
    console.error('webhook failed:', e && e.message);
    return b.send(res, 500, { error: 'failed' }); // Stripe tries again later
  }
}

module.exports = handler;
// Keep the body unparsed, so the signature can be checked
module.exports.config = { api: { bodyParser: false } };
