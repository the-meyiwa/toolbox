#!/usr/bin/env node
/* Nightly billing reconciliation.
   Compares what Flutterwave charged (toolbox_private.subscription_charges) with
   what we granted (subscriptions + subscription_events) and exits non-zero when
   they disagree, so a cron or a GitHub Action can alert on drift.

   Run: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reconcile-billing.mjs [--days 90]
   Nothing is written. This only reports. */

const clean = value => String(value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
const url = clean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL).replace(/\/$/, '');
const key = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
const daysArg = process.argv.indexOf('--days');
const days = daysArg > -1 ? Number(process.argv[daysArg + 1]) || 30 : 30;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(2);
}

async function db(path) {
  const response = await fetch(url + '/rest/v1/' + path, {
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Accept-Profile': 'toolbox_private',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('Supabase ' + response.status + ' on ' + path.split('?')[0] + ': ' + (await response.text()).slice(0, 200));
  return response.json();
}

const since = new Date(Date.now() - days * 86400000).toISOString();
const [charges, events, subscriptions] = await Promise.all([
  db('subscription_charges?paid_at=gte.' + since + '&select=provider_tx_ref,user_id,provider_subscription_id,status,amount,currency,event,plan,plan_interval'),
  db('subscription_events?created_at=gte.' + since + '&select=tx_ref,user_id,plan,amount,currency'),
  db('subscriptions?select=user_id,plan,status,interval,amount,currency,provider_ref,provider_subscription_id,current_period_end,grace_until'),
]);

const problems = [];
const eventRefs = new Set(events.map(event => event.tx_ref));
const paidCharges = charges.filter(charge => charge.status === 'successful');

for (const charge of paidCharges) {
  if (!charge.user_id) problems.push('unattributed paid charge ' + charge.provider_tx_ref + ' (' + charge.amount + ' ' + charge.currency + ')');
  else if (!eventRefs.has(charge.provider_tx_ref)) problems.push('paid charge with no granted event ' + charge.provider_tx_ref + ' for ' + charge.user_id);
}

const byUser = new Map();
for (const charge of paidCharges) if (charge.user_id) byUser.set(charge.user_id, [...(byUser.get(charge.user_id) || []), charge]);

for (const row of subscriptions) {
  if (row.plan === 'free') continue;
  const paid = byUser.get(row.user_id) || [];
  const live = !row.current_period_end || Date.parse(row.current_period_end) > Date.now() || (row.grace_until && Date.parse(row.grace_until) > Date.now());
  if (row.status === 'active' && !paid.length) problems.push('active ' + row.plan + ' with no paid charge in ' + days + ' days: ' + row.user_id);
  if (row.status === 'active' && !live) problems.push('active ' + row.plan + ' whose period and grace both ended: ' + row.user_id);
  if (row.plan !== 'free' && !row.provider_subscription_id && paid.length > 1) problems.push('recurring account without a provider subscription id: ' + row.user_id);
}

const report = {
  checkedAt: new Date().toISOString(), windowDays: days,
  charges: charges.length, paidCharges: paidCharges.length,
  unattributed: charges.filter(charge => !charge.user_id).length,
  subscriptions: subscriptions.length, problems,
};
console.log(JSON.stringify(report, null, 2));
process.exit(problems.length ? 1 : 0);
