/* ============================================================
   TOOLBOX — Subscription state in the browser

   The server decides what a plan is worth. This module keeps the
   answer, so screens can ask "may I?" without a round trip, and
   repaints when the answer changes.
   ============================================================ */

import { getCurrentUser } from './supabase.js';
import { activePlan, entitlementsFor, isInterval, isPlanId } from './plans.js';

const KEY = 'toolbox_plan_v1';
let state = { loaded: false, plan: 'free', status: 'none', currentPeriodEnd: null, cancelAtPeriodEnd: false, interval: null, currency: null, amount: null, entitlements: entitlementsFor('free') };
let accountId = null;
let sequence = 0;
let catalogCache = null;

export const getSubscription = () => ({ ...state });
export const subscriptionPlan = () => activePlan(state, Date.now());
export const planEntitlement = key => entitlementsFor(subscriptionPlan())[key] ?? null;

/** True when the plan in force includes the named capability. */
export function planAllows(capability) {
  return Boolean(entitlementsFor(subscriptionPlan())[capability]);
}

export function planIsAtLeast(plan) {
  const order = ['free', 'plus', 'pro'];
  return order.indexOf(subscriptionPlan()) >= order.indexOf(String(plan || 'free'));
}

function save(next) {
  state = Object.freeze({ ...state, ...next, entitlements: entitlementsFor(activePlan(next, Date.now())) });
  try { if (accountId) localStorage.setItem(KEY, JSON.stringify({ ...state, accountId })); } catch { /* storage off */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('toolbox:planchange', { detail: state }));
}

function restore() {
  const user = getCurrentUser();
  if (!user) return;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved?.accountId === user.id) {
      accountId = user.id;
      state = Object.freeze({ ...saved, entitlements: entitlementsFor(activePlan(saved, Date.now())) });
    }
  } catch { /* ignore */ }
}

export class BillingRequestError extends Error {
  constructor(message, { status = 0 } = {}) { super(message); this.status = status; }
}

/** One call to /api/billing/*. */
export async function billingRequest(path, body = null) {
  const user = getCurrentUser();
  const response = await fetch('/api/billing/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(user?.token ? { Authorization: 'Bearer ' + user.token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new BillingRequestError(data.error || (response.status === 404
      ? 'The Toolbox server does not have subscriptions yet. It needs redeploying with the latest code.'
      : "The Toolbox server isn't answering. Try again in a minute."), { status: response.status });
  }
  return data;
}

/** The plan catalog, from the server so prices match what will be charged. */
export async function planCatalog() {
  if (catalogCache) return catalogCache;
  catalogCache = await billingRequest('plans');
  return catalogCache;
}

export async function refreshSubscription() {
  const user = getCurrentUser();
  if (!user) { state = { loaded: false, plan: 'free', status: 'none', currentPeriodEnd: null, cancelAtPeriodEnd: false, interval: null, currency: null, amount: null, entitlements: entitlementsFor('free') }; accountId = null; return state; }
  const mine = ++sequence;
  const data = await billingRequest('status');
  if (getCurrentUser()?.id !== user.id || mine !== sequence) return state;
  accountId = user.id;
  save({ loaded: true, ...data, plan: activePlan({ plan: data.plan, status: data.status, currentPeriodEnd: data.currentPeriodEnd }, Date.now()) });
  return state;
}

/** Opens the Flutterwave checkout for a plan and confirms it with the server. */
export async function startCheckout({ plan, interval = 'month', currency = 'NGN', onProgress = () => {}, onPaid = () => {}, onClose = () => {} }) {
  if (!isPlanId(plan)) throw new BillingRequestError('Unknown plan.');
  if (!isInterval(interval)) throw new BillingRequestError('Choose monthly or yearly.');
  const intent = await billingRequest('checkout', { plan, interval, currency });
  await loadCheckout();
  window.FlutterwaveCheckout({
    public_key: intent.public_key,
    tx_ref: intent.tx_ref,
    amount: intent.amount,
    currency: intent.currency,
    customer: intent.customer,
    ...(intent.payment_plan ? { payment_plan: intent.payment_plan } : {}),
    customizations: { title: 'Toolbox ' + (plan[0].toUpperCase() + plan.slice(1)), description: interval === 'year' ? 'Yearly plan' : 'Monthly plan' },
    callback: async payment => {
      onProgress('Confirming your payment…');
      try {
        const result = await billingRequest('verify', { reference: intent.tx_ref, transactionId: payment.transaction_id || payment.id });
        accountId = getCurrentUser()?.id || null;
        save({ loaded: true, ...result, plan: activePlan(result, Date.now()) });
        onPaid(result);
      } catch (error) { onProgress(error.message); }
    },
    onclose: onClose,
  });
  return intent;
}

export async function cancelSubscription() {
  const result = await billingRequest('cancel', {});
  save({ loaded: true, ...result, plan: activePlan(result, Date.now()) });
  return result;
}

let scriptPromise;
function loadCheckout() {
  if (typeof window.FlutterwaveCheckout === 'function') return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.flutterwave.com/v3.js';
    script.async = true;
    script.onload = resolve;
    script.onerror = () => { script.remove(); scriptPromise = null; reject(new BillingRequestError('Checkout could not load. Please try again.')); };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function installSubscription() {
  const refresh = () => {
    restore();
    if (getCurrentUser()) refreshSubscription().catch(() => {});
    else save({ loaded: false, plan: 'free', status: 'none', currentPeriodEnd: null, cancelAtPeriodEnd: false, entitlements: entitlementsFor('free') });
  };
  window.addEventListener('toolbox:authchange', refresh);
  refresh();
}
