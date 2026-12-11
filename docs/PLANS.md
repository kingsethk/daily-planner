# Free plan and Progrex Plus

- **Free:** every planner feature, with a small ad tab people can open and close.
- **Plus ($5 a month):** no ad tab.

It is all built but switched off: `PLANS_ENABLED` in `js/config.js` is `false`.
To look at it, sign in and open the site with `?plans=preview` at the end of the address.

## Turning it on

Use Stripe's test mode for steps 1 to 6, then repeat 1 to 4 in live mode.

1. **Database:** run `supabase/migrations/20261211_subscriptions.sql` in the Supabase SQL editor.
2. **Stripe product:** create "Progrex Plus", $5.00 USD, recurring monthly. Copy its price ID (`price_...`).
3. **Stripe webhook:** add the endpoint `https://progrexdaily.vercel.app/api/billing/webhook` with the events
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Copy its signing secret (`whsec_...`).
   Also turn on the customer portal, so people can cancel.
4. **Vercel environment variables** (Production), then redeploy:
   `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET`.
   `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` are already used by the calendar feed.
5. **Test** with `?plans=preview` and a Stripe test card: subscribe, check the ad tab goes away, cancel.
6. Publish a privacy policy and terms (Stripe and ad networks ask for them).
7. Set `PLANS_ENABLED = true`. The home page wording switches by itself.

Never put a secret key in this repository or in anything under `js/`.

## How it works

- `js/plans.js` shows the ad tab, the Plus window and the plan card in Settings.
- `api/billing/checkout.js` and `portal.js` open Stripe's own pages. Card details never reach Progrex.
- `api/billing/webhook.js` is the only code that can turn Plus on or off. It checks Stripe's signature first.
- The `subscriptions` table is read-only for users, so nobody can give themselves Plus.
- Until an ad network is added, the ad tab shows our own messages (`HOUSE_ADS` in `js/plans.js`).
