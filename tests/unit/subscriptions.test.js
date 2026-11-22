import test from 'node:test';
import assert from 'node:assert/strict';

import {
  activePlan, entitlementsFor, isInterval, isPlanId, planPrice, planRank, quotePlan, publicCatalog, YEARLY_MONTHS_CHARGED,
} from '../../js/lib/plans.js';
import {
  billingCredentials, missingBillingSettings, paymentPlanId, periodEndFrom, validWebhookHash, validateCharge, OWNER_EMAILS,
} from '../../server-billing.js';

const DAY = 86400000;

test('the catalog prices every paid plan in both currencies', () => {
  for (const id of ['plus', 'pro']) {
    assert.ok(planPrice(id, 'month', 'NGN') > 0, id + ' NGN');
    assert.ok(planPrice(id, 'month', 'USD') > 0, id + ' USD');
  }
  assert.equal(planPrice('free', 'month', 'NGN'), 0);
});

test('a yearly plan is ten months of the monthly price', () => {
  const monthly = planPrice('plus', 'month', 'NGN');
  assert.equal(planPrice('plus', 'year', 'NGN'), monthly * YEARLY_MONTHS_CHARGED);
  assert.equal(YEARLY_MONTHS_CHARGED, 10);
});

test('unknown plans and currencies are refused, not guessed', () => {
  assert.equal(isPlanId('enterprise'), false);
  assert.equal(isPlanId('free'), true);
  assert.equal(isInterval('week'), false);
  assert.equal(quotePlan('nope', 'month', 'NGN').ok, false);
  assert.equal(quotePlan('free', 'month', 'NGN').ok, false);
  assert.equal(quotePlan('plus', 'month', 'EUR').ok, false);
  assert.deepEqual(quotePlan('pro', 'year', 'NGN'), { ok: true, plan: 'pro', interval: 'year', currency: 'NGN', amount: 60000, periodDays: 365 });
});

test('a paid plan stays in force until its period ends, then drops to free', () => {
  const now = Date.now();
  const end = new Date(now + 10 * DAY).toISOString();
  assert.equal(activePlan({ plan: 'plus', status: 'active', currentPeriodEnd: end }, now), 'plus');
  assert.equal(activePlan({ plan: 'plus', status: 'canceled', currentPeriodEnd: end }, now), 'plus');
  assert.equal(activePlan({ plan: 'plus', status: 'active', currentPeriodEnd: new Date(now - DAY).toISOString() }, now), 'free');
  assert.equal(activePlan({ plan: 'plus', status: 'expired', currentPeriodEnd: end }, now), 'free');
  assert.equal(activePlan(null, now), 'free');
  assert.equal(activePlan({ plan: 'free', status: 'active', currentPeriodEnd: null }, now), 'free');
});

test('plans rank upward and entitlements follow the plan', () => {
  assert.ok(planRank('pro') > planRank('plus'));
  assert.ok(planRank('plus') > planRank('free'));
  assert.ok(entitlementsFor('pro').assistantTurnsPerDay > entitlementsFor('plus').assistantTurnsPerDay);
  assert.equal(entitlementsFor('made-up').assistantTurnsPerDay, entitlementsFor('free').assistantTurnsPerDay);
  assert.equal(entitlementsFor('free').earlyAccess, false);
  assert.equal(entitlementsFor('plus').earlyAccess, true);
});

test('the public catalog carries no money the server would dispute', () => {
  const catalog = publicCatalog();
  assert.equal(catalog.plans.length, 3);
  assert.equal(catalog.yearlyMonthsCharged, YEARLY_MONTHS_CHARGED);
  for (const plan of catalog.plans) {
    assert.equal(plan.yearlyPrices.NGN, plan.prices.NGN * YEARLY_MONTHS_CHARGED);
    assert.equal('id' in plan && 'features' in plan, true);
  }
});

test('a charge counts only when it is paid, for this reference, this currency and enough money', () => {
  const intent = { tx_ref: 'SUB-1', amount: 2500, currency: 'NGN' };
  const good = { status: 'successful', tx_ref: 'SUB-1', amount: 2500, currency: 'NGN' };
  assert.equal(validateCharge(good, intent), true);
  assert.equal(validateCharge({ ...good, status: 'failed' }, intent), false);
  assert.equal(validateCharge({ ...good, tx_ref: 'SUB-2' }, intent), false);
  assert.equal(validateCharge({ ...good, amount: 2400 }, intent), false);
  assert.equal(validateCharge({ ...good, amount: 2500.001 }, intent), true);
  assert.equal(validateCharge({ ...good, currency: 'USD' }, intent), false);
  assert.equal(validateCharge(null, intent), false);
});

test('a webhook is genuine only when its hash matches exactly', () => {
  assert.equal(validWebhookHash('abc123', 'abc123'), true);
  assert.equal(validWebhookHash('abc124', 'abc123'), false);
  assert.equal(validWebhookHash('short', 'longer-hash'), false);
  assert.equal(validWebhookHash('', ''), false);
  assert.equal(validWebhookHash(undefined, 'abc'), false);
});

test('periods are 30 days monthly and 365 days yearly', () => {
  const from = Date.parse('2026-01-01T00:00:00.000Z');
  assert.equal(periodEndFrom('month', from), new Date(from + 30 * DAY).toISOString());
  assert.equal(periodEndFrom('year', from), new Date(from + 365 * DAY).toISOString());
});

test('billing settings are named when missing, never printed', () => {
  const missing = missingBillingSettings({});
  assert.deepEqual(missing, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  assert.deepEqual(missingBillingSettings({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }), []);
});

test('checkout needs both Flutterwave keys; the hash is only needed for renewals', () => {
  const none = billingCredentials({});
  assert.equal(none.checkoutReady, false);
  const half = billingCredentials({ FLUTTERWAVE_PUBLIC_KEY: 'FLWPUBK-abc-X' });
  assert.equal(half.checkoutReady, false);
  const full = billingCredentials({ FLUTTERWAVE_PUBLIC_KEY: 'FLWPUBK-abc-X', FLUTTERWAVE_SECRET_KEY: 'FLWSECK-abc-X' });
  assert.equal(full.checkoutReady, true);
  assert.equal(full.recurrentReady, false);
  assert.equal(billingCredentials({ FLUTTERWAVE_PUBLIC_KEY: 'p', FLUTTERWAVE_SECRET_KEY: 's', FLW_SECRET_HASH: 'h' }).recurrentReady, true);
  assert.equal(billingCredentials({ FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-abc-X' }).testMode, true);
});

test('recurring payment plan ids are read per plan and interval', () => {
  const env = { FLW_PLAN_PLUS_MONTH: ' 12345 ' };
  assert.equal(paymentPlanId(env, 'plus', 'month'), '12345');
  assert.equal(paymentPlanId(env, 'plus', 'year'), '');
});

test('only the owner addresses may grant a plan by hand', () => {
  assert.deepEqual([...OWNER_EMAILS], ['meyigbenee@icloud.com', 'meeyigbenee@gmail.com']);
});
