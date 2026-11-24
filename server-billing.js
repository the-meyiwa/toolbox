/* ============================================================
   TOOLBOX — Subscriptions

   /api/billing/plans     the catalog and live prices
   /api/billing/status    the signed-in person's plan and entitlements
   /api/billing/checkout  a payment to open in the Flutterwave checkout
   /api/billing/verify    confirms a payment and starts or extends a plan
   /api/billing/cancel    stops the next charge, keeps the paid period
   /api/billing/webhook   renewals and cancellations from Flutterwave
   /api/billing/grant     the owner granting a plan by hand (testing, favours)

   The browser never sends a plan, a price or an expiry that is believed:
   the plan and amount are looked up in js/lib/plans.js, and the payment is
   confirmed with Flutterwave before anything is written.
   ============================================================ */

import crypto, { randomUUID } from 'node:crypto';
import {
  activePlan, entitlementsFor, isInterval, isPaidPlan, isPlanId, planPrice, quotePlan, PLANS,
} from './js/lib/plans.js';
import { createFlutterwaveClient, FlutterwaveError } from './server-flutterwave.js';

const CURRENCIES = ['NGN', 'USD', 'CAD', 'GBP'];
const setting = value => String(value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();

/** The people who may grant plans by hand. */
export const OWNER_EMAILS = Object.freeze(['meyigbenee@icloud.com', 'meeyigbenee@gmail.com']);

export class BillingError extends Error {
  constructor(message, { status = 503 } = {}) { super(message); this.status = status; }
}

export function billingCredentials(env = {}) {
  const publicKey = setting(env.FLUTTERWAVE_PUBLIC_KEY || env.FLW_PUBLIC_KEY);
  const secretKey = setting(env.FLUTTERWAVE_SECRET_KEY || env.FLW_SECRET_KEY);
  const testMode = /^FLWSECK_TEST-/i.test(secretKey) || /sandbox|test/i.test(setting(env.FLW_ENVIRONMENT || ''));
  const hash = setting(env.FLW_SECRET_HASH || env.FLUTTERWAVE_SECRET_HASH || env.FLW_WEBHOOK_HASH);
  return {
    publicKey,
    secretKey,
    hash,
    testMode,
    checkoutReady: Boolean(publicKey && secretKey),
    recurrentReady: Boolean(secretKey && hash),
  };
}

/** Flutterwave payment plan ids for recurring charges, per plan and interval. */
export function paymentPlanId(env, plan, interval) {
  const name = 'FLW_PLAN_' + String(plan).toUpperCase() + '_' + String(interval).toUpperCase();
  return setting(env[name]);
}

/** Missing server settings, by name only. */
export function missingBillingSettings(env = {}) {
  const base = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  return [
    ['SUPABASE_URL', base],
    ['SUPABASE_SERVICE_ROLE_KEY', env.SUPABASE_SERVICE_ROLE_KEY],
  ].filter(([, value]) => !setting(value)).map(([name]) => name);
}

/** A Flutterwave webhook is genuine only when its hash matches the dashboard's. */
export function validWebhookHash(received, expected) {
  const a = Buffer.from(String(received || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (!a.length || !b.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** A paid charge for this exact subscription, for at least the amount asked. */
export function validateCharge(payment, intent) {
  const status = String(payment?.status || payment?.charge_status || '').toLowerCase();
  const paid = status === 'successful' || status === 'success' || status === 'succeeded';
  const ref = payment?.tx_ref || payment?.reference;
  const sameRef = Boolean(ref && intent?.tx_ref && ref === intent.tx_ref);
  const sameCurrency = String(payment?.currency || '').toUpperCase() === String(intent?.currency || '').toUpperCase();
  const amount = Number(payment?.amount);
  const enough = Number.isFinite(amount) && amount + 0.005 >= Number(intent?.amount);
  return paid && sameRef && sameCurrency && enough;
}

export function periodEndFrom(interval, from = Date.now()) {
  const days = interval === 'year' ? 365 : 30;
  return new Date(from + days * 86400000).toISOString();
}

export function createBillingHandler({ env = process.env, fetcher = fetch, now = Date.now } = {}) {
  const creds = billingCredentials(env);
  const v4 = createFlutterwaveClient({ env, fetcher, now });
  const base = () => setting(env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/$/, '');
  const serviceKey = () => setting(env.SUPABASE_SERVICE_ROLE_KEY);
  const log = (...parts) => console.error('[billing]', ...parts);
  const TABLE = 'subscriptions';
  const EVENTS = 'subscription_events';

  async function jsonFetch(url, options = {}, service = 'supabase') {
    let response;
    try {
      response = await fetcher(url, { ...options, signal: AbortSignal.timeout(15000) });
    } catch (error) {
      log(service, 'unreachable', url.split('?')[0], error?.message);
      throw new BillingError('The server could not reach ' + (service === 'flutterwave' ? 'Flutterwave' : 'the Toolbox database') + '. Please try again shortly.');
    }
    if (!response.ok) {
      const detail = typeof response.text === 'function' ? await response.text().catch(() => '') : '';
      log(service, response.status, url.split('?')[0], String(detail).slice(0, 300));
      if (service === 'flutterwave') throw new BillingError('Flutterwave is not answering right now. Please try again shortly.');
      if (/PGRST20[25]|42P01|42883|does not exist|Could not find/i.test(detail)) {
        throw new BillingError('Subscriptions are not set up in the database yet: run supabase/subscriptions.sql in the Supabase SQL editor.');
      }
      throw new BillingError('The Toolbox database is not answering right now. Please try again shortly.');
    }
    return response.status === 204 ? null : response.json();
  }

  const db = (path, options = {}) => jsonFetch(base() + '/rest/v1/' + path, {
    ...options,
    headers: { apikey: serviceKey(), Authorization: 'Bearer ' + serviceKey(), 'Content-Type': 'application/json', Prefer: 'return=representation', 'Accept-Profile': 'toolbox_private', 'Content-Profile': 'toolbox_private', ...options.headers },
  });

  async function authenticate(request) {
    const authorization = request.headers.authorization || '';
    if (!/^Bearer [\w.-]+$/.test(authorization)) throw new BillingError('Sign in to your Toolbox account to continue.', { status: 401 });
    const response = await fetcher(base() + '/auth/v1/user', { headers: { apikey: serviceKey(), Authorization: authorization }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new BillingError('Your session has expired. Please sign in again.', { status: 401 });
    const user = await response.json();
    if (!user?.id || !user?.email) throw new BillingError('A verified Toolbox account is required.', { status: 401 });
    return user;
  }

  async function readBody(request) {
    let text = '';
    for await (const chunk of request) {
      text += chunk;
      if (Buffer.byteLength(text) > 8192) throw new BillingError('Request is too large.', { status: 413 });
    }
    try { return JSON.parse(text || '{}'); } catch { throw new BillingError('Invalid request.', { status: 400 }); }
  }

  const rowFor = async userId => {
    const rows = await db(TABLE + '?user_id=eq.' + encodeURIComponent(userId) + '&select=*');
    return rows?.[0] || null;
  };

  function describe(row) {
    const plan = row ? activePlan({ plan: row.plan, status: row.status, currentPeriodEnd: row.current_period_end }, now()) : 'free';
    return {
      plan,
      status: row?.status || 'none',
      interval: row?.interval || null,
      currency: row?.currency || null,
      amount: row?.amount ?? null,
      startedAt: row?.started_at || null,
      currentPeriodEnd: row?.current_period_end || null,
      cancelAtPeriodEnd: !!row?.cancel_at_period_end,
      provider: row?.provider || null,
      entitlements: entitlementsFor(plan),
    };
  }

  async function verifyCharge(intent, transactionId) {
    const idStr = transactionId != null ? String(transactionId) : '';
    let payment = null;
    if (v4.configured() && idStr && (idStr.startsWith('chg_') || !creds.secretKey)) {
      try { payment = await v4.getCharge(idStr); } catch (error) { if (!creds.secretKey) throw error; }
    }
    if (!payment && creds.secretKey) {
      const path = idStr
        ? 'transactions/' + encodeURIComponent(idStr) + '/verify'
        : 'transactions/verify_by_reference?tx_ref=' + encodeURIComponent(intent.tx_ref);
      const result = await jsonFetch('https://api.flutterwave.com/v3/' + path, { headers: { Authorization: 'Bearer ' + creds.secretKey } }, 'flutterwave');
      if (result?.status !== 'success') throw new BillingError('Payment confirmation is not available yet. Try again shortly.');
      payment = result.data;
    } else if (!payment) {
      throw new BillingError('The server cannot confirm payments yet: FLUTTERWAVE_SECRET_KEY is missing.');
    }
    if (!validateCharge(payment, intent)) throw new BillingError('This payment has not been confirmed, so no plan was started.', { status: 409 });
    return payment;
  }

  /** Writes the paid period. Safe to call twice: the tx_ref is recorded once. */
  async function activate({ userId, plan, interval, currency, amount, txRef, transactionId }) {
    const existing = await rowFor(userId);
    const startFrom = existing?.current_period_end && existing.plan === plan
      ? Math.max(now(), Date.parse(existing.current_period_end)) : now();
    const patch = {
      user_id: userId,
      plan,
      status: 'active',
      interval,
      currency,
      amount,
      provider: 'flutterwave',
      provider_ref: txRef,
      started_at: new Date(now()).toISOString(),
      current_period_end: periodEndFrom(interval, startFrom),
      cancel_at_period_end: false,
      updated_at: new Date(now()).toISOString(),
    };
    const saved = await db(TABLE + '?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify([patch]),
    });
    await db(EVENTS, { method: 'POST', body: JSON.stringify([{
      user_id: userId, tx_ref: txRef, transaction_id: transactionId || null,
      plan, interval, amount, currency, event: 'payment', created_at: new Date(now()).toISOString(),
    }]) }).catch(error => log('event', txRef, error.message));
    return describe(saved?.[0] || patch);
  }

  return async function handleBillingRequest(request, response, url) {
    if (!url?.pathname?.startsWith('/api/billing/')) return false;
    const send = (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(data));
    };
    try {
      const route = url.pathname.slice('/api/billing/'.length);
      if (route === 'plans' && request.method === 'GET') {
        send(200, { ...catalog(), currency: String(url.searchParams.get('currency') || 'NGN').toUpperCase(), checkoutReady: creds.checkoutReady });
        return true;
      }
      if (route === 'webhook' && request.method === 'POST') {
        if (!creds.hash) throw new BillingError('Webhooks are not switched on: the server is missing FLW_SECRET_HASH.', { status: 503 });
        if (!validWebhookHash(request.headers['verif-hash'] || request.headers['x-flutterwave-signature'], creds.hash)) {
          throw new BillingError('Not a genuine Flutterwave webhook.', { status: 401 });
        }
        const body = await readBody(request);
        const data = body?.data || body || {};
        const txRef = String(data.tx_ref || data.reference || '');
        if (!txRef.startsWith('SUB-')) { send(200, { ignored: true }); return true; }
        const rows = await db(TABLE + '?provider_ref=eq.' + encodeURIComponent(txRef) + '&select=*');
        const row = rows?.[0];
        if (!row) { send(200, { ignored: true }); return true; }
        const event = String(body['event.type'] || body.event || body['event'] || '').toLowerCase();
        if (event.includes('cancel')) {
          await db(TABLE + '?user_id=eq.' + encodeURIComponent(row.user_id), { method: 'PATCH', body: JSON.stringify({ status: 'canceled', cancel_at_period_end: true, updated_at: new Date(now()).toISOString() }) });
        } else if (String(data.status || '').toLowerCase() === 'successful') {
          await activate({ userId: row.user_id, plan: row.plan, interval: row.interval, currency: row.currency, amount: Number(data.amount) || row.amount, txRef, transactionId: data.id });
        }
        send(200, { received: true });
        return true;
      }
      if (missingBillingSettings(env).length || !creds.checkoutReady) {
        const missing = missingBillingSettings(env);
        throw new BillingError(missing.length
          ? 'Subscriptions are not switched on yet: the server is missing ' + missing.join(', ') + '.'
          : 'Subscriptions are not switched on yet: the server is missing FLUTTERWAVE_PUBLIC_KEY or FLUTTERWAVE_SECRET_KEY.');
      }
      if (route === 'status' && request.method === 'GET') {
        const user = await authenticate(request);
        send(200, describe(await rowFor(user.id)));
        return true;
      }
      if (route === 'checkout' && request.method === 'POST') {
        const user = await authenticate(request);
        const body = await readBody(request);
        const plan = String(body.plan || '');
        const interval = String(body.interval || 'month');
        const currency = String(body.currency || 'NGN').toUpperCase();
        if (!isPlanId(plan)) throw new BillingError('Unknown plan.', { status: 400 });
        if (!isInterval(interval)) throw new BillingError('Choose monthly or yearly.', { status: 400 });
        if (!CURRENCIES.includes(currency)) throw new BillingError('Unsupported currency.', { status: 400 });
        const quote = quotePlan(plan, interval, currency);
        if (!quote.ok) throw new BillingError(quote.error, { status: 400 });
        const current = await rowFor(user.id);
        if (activePlan({ plan: current?.plan, status: current?.status, currentPeriodEnd: current?.current_period_end }, now()) === plan) {
          throw new BillingError('You are already on this plan.', { status: 409 });
        }
        const txRef = 'SUB-' + randomUUID();
        const pending = {
          user_id: user.id, plan, status: 'pending', interval, currency, amount: quote.amount,
          provider: 'flutterwave', provider_ref: txRef, started_at: new Date(now()).toISOString(),
          current_period_end: null, cancel_at_period_end: false, updated_at: new Date(now()).toISOString(),
        };
        // One row per account: an abandoned checkout is replaced, not duplicated.
        if (current) await db(TABLE + '?user_id=eq.' + encodeURIComponent(user.id), { method: 'PATCH', body: JSON.stringify(pending) });
        else await db(TABLE, { method: 'POST', body: JSON.stringify([pending]) });
        const planId = paymentPlanId(env, plan, interval);
        send(200, {
          tx_ref: txRef, plan, interval, currency, amount: quote.amount,
          public_key: creds.publicKey,
          customer: { email: user.email },
          ...(planId ? { payment_plan: planId } : {}),
          recurring: Boolean(planId),
        });
        return true;
      }
      if (route === 'verify' && request.method === 'POST') {
        const user = await authenticate(request);
        const body = await readBody(request);
        if (!/^SUB-[a-f0-9-]{36}$/.test(String(body.reference || ''))) throw new BillingError('Invalid subscription reference.', { status: 400 });
        const rows = await db(TABLE + '?provider_ref=eq.' + encodeURIComponent(body.reference) + '&select=*');
        const intent = rows?.[0];
        if (!intent) throw new BillingError('Subscription not found.', { status: 404 });
        if (intent.user_id !== user.id) throw new BillingError('This payment belongs to another account.', { status: 403 });
        if (intent.status === 'active' && intent.current_period_end && Date.parse(intent.current_period_end) > now()) {
          send(200, describe(intent));
          return true;
        }
        const payment = await verifyCharge({ tx_ref: intent.provider_ref, amount: intent.amount, currency: intent.currency }, body.transactionId);
        send(200, await activate({
          userId: user.id, plan: intent.plan, interval: intent.interval, currency: intent.currency,
          amount: Number(payment.amount) || intent.amount, txRef: intent.provider_ref,
          transactionId: payment.id || payment.transaction_id,
        }));
        return true;
      }
      if (route === 'cancel' && request.method === 'POST') {
        const user = await authenticate(request);
        const row = await rowFor(user.id);
        if (!row || activePlan({ plan: row.plan, status: row.status, currentPeriodEnd: row.current_period_end }, now()) === 'free') {
          throw new BillingError('There is no paid plan to cancel.', { status: 404 });
        }
        const saved = await db(TABLE + '?user_id=eq.' + encodeURIComponent(user.id), { method: 'PATCH', body: JSON.stringify({ cancel_at_period_end: true, updated_at: new Date(now()).toISOString() }) });
        send(200, describe(saved?.[0] || { ...row, cancel_at_period_end: true }));
        return true;
      }
      if (route === 'grant' && request.method === 'POST') {
        // Only the owner, only with a session that the database itself vouches for.
        const user = await authenticate(request);
        if (!OWNER_EMAILS.includes(String(user.email).toLowerCase())) throw new BillingError('Only the owner can grant plans.', { status: 403 });
        const body = await readBody(request);
        const plan = String(body.plan || '');
        const interval = isInterval(body.interval) ? body.interval : 'month';
        if (!isPaidPlan(plan)) throw new BillingError('Choose a paid plan.', { status: 400 });
        send(200, await activate({
          userId: String(body.userId || user.id), plan, interval, currency: 'NGN',
          amount: planPrice(plan, interval, 'NGN'), txRef: 'SUB-' + randomUUID(), transactionId: null,
        }));
        return true;
      }
      throw new BillingError('Not found.', { status: 404 });
    } catch (error) {
      const known = error instanceof BillingError || error instanceof FlutterwaveError;
      if (!known) log('unexpected', url.pathname, error?.stack || error);
      send(error.status || 503, { error: known ? error.message : 'Something went wrong on the server while handling billing. Please try again.' });
    }
    return true;
  };
}

export const handleBillingRequest = createBillingHandler();

function catalog() {
  return {
    plans: PLANS.map(plan => ({
      id: plan.id, name: plan.name, tagline: plan.tagline,
      prices: { ...plan.prices }, features: [...plan.features], entitlements: { ...plan.entitlements },
    })),
    intervals: ['month', 'year'],
  };
}
