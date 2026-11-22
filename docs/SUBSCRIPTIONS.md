# Subscriptions

Plans are defined once, in `js/lib/plans.js`, and that file is imported by both the site and the server. The server never
accepts a plan, a price or an expiry from the browser: it looks the plan up, quotes the price itself, and confirms
every payment with Flutterwave before writing anything.

## Plans

| Plan | NGN/month | USD/month | Assistant turns a day | Storage |
| --- | --- | --- | --- | --- |
| Free | 0 | 0 | 40 | 250 MB |
| Plus | 2,500 | 3 | 300 | 5 GB |
| Pro | 6,000 | 8 | 2,000 | 25 GB |

Yearly billing charges ten months for twelve. Change prices in `js/lib/plans.js` only.

## Routes

- `GET /api/billing/plans` — catalog and live prices (no auth).
- `GET /api/billing/status` — the signed-in plan, period end and entitlements.
- `POST /api/billing/checkout` — body `{ plan, interval, currency }`; returns a Flutterwave reference.
- `POST /api/billing/verify` — body `{ reference, transactionId }`; confirms and starts or extends the plan.
- `POST /api/billing/cancel` — stops renewal, keeps the paid period.
- `POST /api/billing/webhook` — Flutterwave renewals and cancellations, authenticated by the `verif-hash` header.
- `POST /api/billing/grant` — the owner granting a plan to an account by hand.

## What has to be done, in order

1. Run `supabase/subscriptions.sql` in the Supabase SQL editor (idempotent).
2. On the server (Render environment or `.env`):
   - `FLUTTERWAVE_PUBLIC_KEY`, `FLUTTERWAVE_SECRET_KEY` (already there for contributions)
   - `FLW_SECRET_HASH` — the secret hash set in the Flutterwave dashboard webhook settings
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (already there)
3. Point the Flutterwave webhook at `https://tlbox.app/api/billing/webhook`.
4. Optional, for automatic renewal: create a payment plan in the Flutterwave dashboard for each plan and interval,
   then set `FLW_PLAN_PLUS_MONTH`, `FLW_PLAN_PLUS_YEAR`, `FLW_PLAN_PRO_MONTH`, `FLW_PLAN_PRO_YEAR`.
   Without them a plan is a single paid period: it still works, it just does not renew itself.

## How a plan ends

`activePlan()` in `js/lib/plans.js` is the only place that decides. A plan is in force while the status is active,
past_due or trialing and the paid period has not passed. Cancelling sets `cancel_at_period_end`; the plan runs out rather than
snapping off, which is what people expect. Nothing is deleted when a plan lapses.

## Gating

`subscriptionPlan()` and `planAllows(capability)` in `js/lib/subscription.js` answer "is this included". Entitlements
live with the plan in `js/lib/plans.js`. Nothing in the assistant pipeline enforces the daily limit yet: that is the next step,
and it belongs on the server, not in the page.
