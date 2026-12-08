/* ============================================================
   TOOLBOX — Plan limits from the database

   What each plan gets is edited in Toolbox Admin and stored in
   toolbox_private.plan_limits, which is also where the Assistant quota
   and the storage worker read it. This module only keeps the catalog the
   browser receives in step with those rows: no numbers are invented here,
   and a failure leaves the built-in defaults in place.

   Read at most once a minute; public read, no secrets, no people.
   ============================================================ */

import { setPlanOverrides } from './server-lib/plans.js';

const TTL = 60_000;
let last = 0;
let inflight = null;
const setting = value => String(value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();

export function refreshPlanOverrides(env = process.env, { force = false, fetcher = (...args) => fetch(...args) } = {}) {
  const url = setting(env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/$/, '');
  const key = setting(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) return Promise.resolve(null);
  if (!force && Date.now() - last < TTL) return Promise.resolve(null);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetcher(url + '/rest/v1/rpc/toolbox_plan_limits', {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      last = Date.now();
      return setPlanOverrides(data);
    } catch {
      return null;
    }
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Tests only. */
export function resetPlanOverridesForTests() { last = 0; inflight = null; setPlanOverrides(null); }
