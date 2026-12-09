/* ============================================================
   TOOLBOX — The plans block on the Upgrade page

   Prices come from the server; the card says what the plan buys,
   what it costs in the chosen currency, and one button that does the
   one thing available: pay for it, or cancel what you have.
   ============================================================ */

import { getCurrentUser } from './supabase.js';
import {
  billingRequest, cancelSubscription, getSubscription, planCatalog, refreshSubscription, startCheckout,
} from './subscription.js';
import { activePlan } from './plans.js';
import { getSupporterState, refreshSupporterState, supporterRequest } from './supporter.js';

const CURRENCIES = ['NGN', 'USD'];
const money = (amount, currency) => {
  const symbols = { NGN: '\u20a6', USD: '\u0024', GBP: '\u00a3', CAD: 'CA\u0024' };
  const value = Number(amount) || 0;
  return (symbols[currency] || '') + value.toLocaleString('en-NG', { maximumFractionDigits: 2 });
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Paints the plans block into a container. Safe to call again: it replaces
 * its own markup and keeps its chosen currency and interval.
 */
export function mountUpgradePlans(root, { onSignIn } = {}) {
  if (!root) return;
  let currency = 'NGN';
  let interval = 'month';
  let busy = false;
  let catalog = null;

  root.innerHTML = ''
    + '<div class="upgrade-head">'
    + '<h4 class="upgrade-title">Plans</h4>'
    + '<div class="upgrade-switches">'
    + '<div class="upgrade-seg" role="group" aria-label="Billing period">'
    + '<button type="button" data-interval="month" class="is-on">Monthly</button>'
    + '<button type="button" data-interval="year">Yearly</button>'
    + '</div>'
    + '<div class="upgrade-seg" role="group" aria-label="Currency">'
    + '<button type="button" data-currency="NGN" class="is-on">NGN</button>'
    + '<button type="button" data-currency="USD">USD</button>'
    + '</div>'
    + '</div>'
    + '</div>'
    + '<div class="upgrade-grid" id="upgrade-grid"><p class="supporter-note">Loading plans\u2026</p></div>'
    + '<p class="upgrade-status" role="status" aria-live="polite"></p>';

  const grid = root.querySelector('#upgrade-grid');
  const status = root.querySelector('.upgrade-status');
  const say = text => { status.textContent = text || ''; };
  const isCurrent = () => root.isConnected && root.contains(grid);

  root.querySelectorAll('[data-interval]').forEach(button => {
    button.addEventListener('click', () => {
      interval = button.dataset.interval;
      root.querySelectorAll('[data-interval]').forEach(other => other.classList.toggle('is-on', other === button));
      paint();
    });
  });
  root.querySelectorAll('[data-currency]').forEach(button => {
    button.addEventListener('click', () => {
      currency = button.dataset.currency;
      root.querySelectorAll('[data-currency]').forEach(other => other.classList.toggle('is-on', other === button));
      paint();
    });
  });

  function card(plan) {
    const live = getSubscription();
    const current = activePlan(live, Date.now());
    const isThis = current === plan.id;
    const monthly = Number(plan.prices?.[currency]) || 0;
    const price = plan.id === 'free' ? 0 : interval === 'year' ? monthly * 10 : monthly;
    const per = plan.id === 'free' ? 'forever' : interval === 'year' ? 'a year' : 'a month';
    const needsSignIn = !getCurrentUser();
    const label = isThis ? (plan.id === 'free' ? 'Your plan' : 'Current plan')
      : plan.id === 'free' ? 'Downgrade' : (current === 'free' ? 'Choose ' + plan.name : 'Switch to ' + plan.name);
    const disabled = isThis || busy || (plan.id === 'free' && current === 'free');
    const perks = (plan.features || []).map(feature => '<li>' + esc(feature) + '</li>').join('');
    return '<article class="upgrade-card' + (isThis ? ' is-current' : '') + (plan.id === 'pro' ? ' is-featured' : '') + '" data-plan="' + esc(plan.id) + '">'
      + '<header><h5>' + esc(plan.name) + '</h5><p>' + esc(plan.tagline) + '</p></header>'
      + '<p class="upgrade-price"><strong>' + (plan.id === 'free' ? 'Free' : money(price, currency)) + '</strong><span>' + per + '</span></p>'
      + (plan.id !== 'free' && interval === 'year' ? '<p class="upgrade-save">Two months cheaper than monthly</p>' : '')
      + '<ul>' + perks + '</ul>'
      + '<button type="button" class="btn ' + (isThis ? 'btn-secondary' : 'btn-primary') + '" data-choose="' + esc(plan.id) + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>'
      + '</article>';
  }

  function paint() {
    if (!catalog) return;
    const live = getSubscription();
    const current = activePlan(live, Date.now());
    const manage = current !== 'free' && live.currentPeriodEnd
      ? '<p class="upgrade-manage">Your ' + esc(current) + ' plan ' + (live.cancelAtPeriodEnd ? 'ends' : 'renews')
        + ' on ' + esc(new Date(live.currentPeriodEnd).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))
        + '. ' + (live.cancelAtPeriodEnd ? '' : '<button type="button" class="upgrade-link" data-cancel>Cancel renewal</button>') + '</p>'
      : '';
    grid.innerHTML = catalog.plans.map(card).join('') + manage;

    grid.querySelectorAll('[data-choose]').forEach(button => {
      button.addEventListener('click', () => choose(button.dataset.choose));
    });
    grid.querySelector('[data-cancel]')?.addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      try {
        await cancelSubscription();
        say('Your plan stays active until the period ends, then returns to Free.');
        await refreshSubscription().catch(() => {});
        paint();
      } catch (error) { say(error.message); event.currentTarget.disabled = false; }
    });
  }

  async function choose(planId) {
    if (busy || !isCurrent()) return;
    if (!getCurrentUser()) { if (onSignIn) onSignIn(); else say('Sign in to choose a plan.'); return; }
    if (planId === 'free') { say('Your plan returns to Free when the current period ends. Use Cancel renewal above.'); return; }
    busy = true;
    grid.querySelectorAll('button').forEach(button => { button.disabled = true; });
    say('Opening checkout\u2026');
    try {
      await startCheckout({
        plan: planId, interval, currency,
        onProgress: text => { if (isCurrent()) say(text); },
        onPaid: result => {
          busy = false;
          say('You are on ' + result.plan + ' until ' + new Date(result.currentPeriodEnd).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '.');
          paint();
        },
        onClose: () => { busy = false; if (isCurrent()) { paint(); if (!status.textContent) say('Checkout closed. Nothing was charged.'); } },
      });
    } catch (error) {
      busy = false;
      say(error.message);
      paint();
    }
  }

  (async () => {
    try {
      [catalog] = await Promise.all([planCatalog(), refreshSubscription().catch(() => null)]);
      if (!isCurrent()) return;
      paint();
    } catch (error) {
      if (isCurrent()) grid.innerHTML = '<p class="supporter-note">' + esc(error.message) + '</p>';
    }
  })();

  // Repaint when a payment lands in another tab or the session changes.
  if (typeof window !== 'undefined') {
    window.addEventListener('toolbox:planchange', () => { if (isCurrent()) paint(); });
  }
}

function renderSupporterControls(container, report) {
  const state = getSupporterState();
  const controls = container.querySelector('#supporter-account-controls');
  if (!controls || !state.supporter) { if (controls) controls.innerHTML = ''; return; }
  controls.innerHTML = `<div class="supporter-member"><span class="supporter-badge">Toolbox Supporter</span>
    <p class="supporter-note">Thank you. Your profile styles and early-access preference live here.</p>
    <label>Profile style<select class="tool-select" id="supporter-style">${['classic', 'etched', 'halo', 'orbit'].map((style) => `<option value="${style}" ${state.profileStyle === style ? 'selected' : ''}>${style[0].toUpperCase() + style.slice(1)}</option>`).join('')}</select></label>
    <label class="supporter-toggle"><input type="checkbox" id="supporter-early" ${state.earlyAccess ? 'checked' : ''}>Enable early-access previews</label>
    <button type="button" class="btn btn-secondary" id="supporter-save">Save supporter preferences</button></div>
    <p class="supporter-status" id="supporter-pref-status" role="status" aria-live="polite"></p>`;
  controls.querySelector('#supporter-save').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      await supporterRequest('preferences', { profileStyle: controls.querySelector('#supporter-style').value, earlyAccess: controls.querySelector('#supporter-early').checked });
      await refreshSupporterState();
      renderSupporterControls(container, report);
      report('Supporter preferences saved.');
    } catch (error) { report(error.message); event.currentTarget.disabled = false; }
  });
}

export function renderUpgradePage(container, { onSignIn } = {}) {
  if (!container) return;
  container.innerHTML = `
    <h3 class="settings-section-title">Upgrade your toolbox</h3>
    <p class="supporter-intro">Pick a plan for more of the Assistant, more storage, and early access.</p>
    <div id="upgrade-plans-root" class="upgrade-plans"></div>
    <div id="supporter-account-controls"></div>`;
  mountUpgradePlans(container.querySelector('#upgrade-plans-root'), { onSignIn });
  const isCurrent = () => container.isConnected && Boolean(container.querySelector('#upgrade-plans-root'));
  const report = (text) => {
    const el = container.querySelector('#supporter-pref-status');
    if (el && isCurrent()) el.textContent = text || '';
  };
  if (getCurrentUser()) {
    refreshSupporterState().then(() => { if (isCurrent()) renderSupporterControls(container, report); }).catch(() => {});
  }
}

export { billingRequest };
