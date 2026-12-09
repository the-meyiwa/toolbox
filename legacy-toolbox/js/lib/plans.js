/* ============================================================
   TOOLBOX — Plans

   One catalog, imported by the site and by the server, so a price
   shown to someone is the price charged. The server never trusts a
   plan or an amount sent from the browser: it looks both up here.

   Adding a plan means adding an entry here, nothing else. Money
   amounts are the price per period in whole units of the currency.
   ============================================================ */

export const PLAN_IDS = ['free', 'plus', 'pro'];
export const INTERVALS = ['month', 'year'];

/** Yearly billing is ten months' worth: two months free. */
export const YEARLY_MONTHS_CHARGED = 10;

export const PLANS = Object.freeze([
  {
    id: 'free',
    name: 'Free',
    tagline: 'Everything Toolbox does today.',
    prices: Object.freeze({ NGN: 0, USD: 0 }),
    entitlements: Object.freeze({
      assistantTurnsPerDay: 40,
      historyDays: 30,
      cloudStorageMb: 250,
      maxUploadMb: 25,
      earlyAccess: false,
      prioritySupport: false,
      assistantModelTier: 'standard',
    }),
    features: Object.freeze([
      'Every public tool',
      'Assistant with a daily limit',
      '30 days of conversation history',
    ]),
  },
  {
    id: 'plus',
    name: 'Plus',
    tagline: 'For coursework and daily use.',
    prices: Object.freeze({ NGN: 2500, USD: 3 }),
    entitlements: Object.freeze({
      assistantTurnsPerDay: 300,
      historyDays: 365,
      cloudStorageMb: 5000,
      maxUploadMb: 100,
      earlyAccess: true,
      prioritySupport: false,
      assistantModelTier: 'standard',
    }),
    features: Object.freeze([
      'Everything in Free',
      '300 assistant messages a day',
      'A year of history and 5 GB of files',
      'Early access to tools before they are public',
    ]),
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For heavy assistant use.',
    prices: Object.freeze({ NGN: 6000, USD: 8 }),
    entitlements: Object.freeze({
      assistantTurnsPerDay: 2000,
      historyDays: 3650,
      cloudStorageMb: 25000,
      maxUploadMb: 250,
      earlyAccess: true,
      prioritySupport: true,
      assistantModelTier: 'preferred',
    }),
    features: Object.freeze([
      'Everything in Plus',
      '2,000 assistant messages a day',
      'Preferred model routing and 25 GB of files',
      'Priority support',
    ]),
  },
]);

const BY_ID = new Map(PLANS.map(plan => [plan.id, plan]));

export const isPlanId = id => BY_ID.has(String(id || ''));
export const isInterval = value => INTERVALS.includes(String(value || ''));
export const planById = id => BY_ID.get(String(id || '')) || null;

/** Higher is better; used only for "is this already covered" checks. */
export function planRank(id) {
  return Math.max(0, PLAN_IDS.indexOf(String(id || 'free')));
}

export function isPaidPlan(id) {
  const plan = planById(id);
  return !!plan && plan.id !== 'free';
}

/** The price charged for one period, in whole currency units. */
export function planPrice(planId, interval = 'month', currency = 'NGN') {
  const plan = planById(planId);
  if (!plan) return null;
  if (plan.id === 'free') return 0;
  const monthly = plan.prices[currency];
  if (!Number.isFinite(monthly)) return null;
  if (interval === 'month') return monthly;
  if (interval === 'year') return monthly * YEARLY_MONTHS_CHARGED;
  return null;
}

/**
 * Limits saved in the database (toolbox_private.plan_limits, edited from
 * Toolbox Admin) win over the constants above. The database is what actually
 * enforces the Assistant and storage limits; this only keeps what the browser
 * and the catalog show in step with it.
 */
let overrides = null;
const OVERRIDE_KEYS = new Set(['assistantTurnsPerDay', 'assistantRequestsPerDay', 'assistantRequestsPerMinute', 'assistantBurst',
  'assistantLightPerDay', 'assistantMaxStepsPerTurn', 'cloudStorageMb', 'maxUploadMb', 'historyDays',
  'earlyAccess', 'prioritySupport', 'assistantModelTier']);

export function setPlanOverrides(next) {
  const clean = {};
  if (next && typeof next === 'object') {
    for (const [plan, limits] of Object.entries(next)) {
      if (!BY_ID.has(plan) || !limits || typeof limits !== 'object') continue;
      const kept = {};
      for (const [key, value] of Object.entries(limits)) {
        if (!OVERRIDE_KEYS.has(key)) continue;
        if (typeof value === 'boolean') kept[key] = value;
        else if (typeof value === 'number' && Number.isFinite(value) && value >= 0) kept[key] = value;
        else if (key === 'assistantModelTier' && (value === 'standard' || value === 'preferred')) kept[key] = value;
      }
      clean[plan] = Object.freeze(kept);
    }
  }
  overrides = Object.keys(clean).length ? Object.freeze(clean) : null;
  return overrides;
}

export function planOverrides() { return overrides; }

export function entitlementsFor(planId) {
  const plan = planById(planId) || BY_ID.get('free');
  const saved = overrides?.[plan.id];
  return saved ? Object.freeze({ ...plan.entitlements, ...saved }) : plan.entitlements;
}

/** What to charge and what it buys, in the shape the browser and the server both use. */
export function quotePlan(planId, interval, currency) {
  if (!isPlanId(planId)) return { ok: false, error: 'Unknown plan.' };
  if (planId === 'free') return { ok: false, error: 'The Free plan does not need a payment.' };
  if (!isInterval(interval)) return { ok: false, error: 'Choose monthly or yearly.' };
  const amount = planPrice(planId, interval, currency);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'That plan is not priced in ' + currency + ' yet.' };
  }
  return { ok: true, plan: planId, interval, currency, amount, periodDays: interval === 'year' ? 365 : 30 };
}

/**
 * The plan in force right now. A subscription keeps its plan until the paid
 * period ends; after that it is Free again, whatever the row says.
 */
export function activePlan(subscription, now = Date.now()) {
  const plan = planById(subscription?.plan)?.id;
  if (!plan || plan === 'free') return 'free';
  const status = String(subscription?.status || '').toLowerCase();
  if (status === 'canceled' && !subscription?.currentPeriodEnd) return 'free';
  if (status !== 'active' && status !== 'canceled' && status !== 'past_due') {
    if (status !== 'trialing') return 'free';
  }
  const end = subscription?.currentPeriodEnd ? Date.parse(subscription.currentPeriodEnd) : NaN;
  if (Number.isFinite(end) && end < now) return 'free';
  return plan;
}

export function entitlementFor(subscription, key, now = Date.now()) {
  return entitlementsFor(activePlan(subscription, now))[key] ?? null;
}

/** True when the plan in force includes a named capability. */
export function planAllows(subscription, capability, now = Date.now()) {
  const entitlements = entitlementsFor(activePlan(subscription, now));
  return Boolean(entitlements[capability]);
}

/** The catalog as the browser receives it: no secrets, no server-only fields. */
export function publicCatalog() {
  return {
    plans: PLANS.map(plan => ({
      id: plan.id,
      name: plan.name,
      tagline: plan.tagline,
      prices: { ...plan.prices },
      yearlyPrices: Object.fromEntries(Object.keys(plan.prices).map(currency => [currency, plan.id === 'free' ? 0 : plan.prices[currency] * YEARLY_MONTHS_CHARGED])),
      features: [...plan.features],
      entitlements: { ...plan.entitlements },
    })),
    intervals: [...INTERVALS],
    yearlyMonthsCharged: YEARLY_MONTHS_CHARGED,
  };
}
