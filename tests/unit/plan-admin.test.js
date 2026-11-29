import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';

import { setPlanOverrides, entitlementsFor } from '../../js/lib/plans.js';
import { refreshPlanOverrides, resetPlanOverridesForTests } from '../../server-plan-limits.js';

const read = (f) => readFile(new URL(`../../supabase/${f}`, import.meta.url), 'utf8');

/** The tables plan-admin.sql edits, as the hardening migration leaves them. */
const PLAN_TABLES = `
  create schema if not exists toolbox_private;
  create table toolbox_private.plan_limits (
    plan text primary key check (plan in ('free','plus','pro')),
    assistant_messages_per_day integer not null,
    assistant_requests_per_day integer not null,
    assistant_requests_per_minute integer not null,
    assistant_burst integer not null,
    assistant_light_per_day integer not null,
    assistant_max_steps_per_turn integer not null,
    cloud_storage_mb integer not null,
    max_upload_mb integer not null,
    history_days integer not null,
    updated_at timestamptz not null default now()
  );
  insert into toolbox_private.plan_limits values
    ('free',   40,  150, 20,  8, 120,  16,   250,  25,   30, now()),
    ('plus',  300,  600, 30, 12, 600,  24,  5000, 100,  365, now()),
    ('pro',  2000, 3000, 40, 20, 2000, 32, 25000, 250, 3650, now());
  create table toolbox_private.subscriptions (
    user_id uuid primary key references auth.users(id) on delete cascade,
    plan text not null check (plan in ('free','plus','pro')),
    status text not null check (status in ('pending','active','past_due','canceled','trialing')),
    interval text check (interval in ('month','year')),
    currency text check (currency in ('NGN','USD','CAD','GBP')),
    amount numeric(12,2),
    provider text not null default 'flutterwave',
    provider_ref text,
    started_at timestamptz,
    current_period_end timestamptz,
    cancel_at_period_end boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  alter table toolbox_private.subscriptions add column if not exists grace_until timestamptz;
  alter table toolbox_private.subscriptions add column if not exists admin_override boolean not null default false;
  create table toolbox_private.subscription_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    tx_ref text unique not null,
    transaction_id text,
    plan text not null,
    interval text,
    amount numeric(12,2),
    currency text,
    event text not null default 'payment',
    created_at timestamptz not null default now()
  );
`;

async function database() {
  const db = await PGlite.create();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email varchar(255), email_confirmed_at timestamptz,
      created_at timestamptz default now(), last_sign_in_at timestamptz, raw_app_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    create table public.profiles(id uuid primary key references auth.users on delete cascade, email text, username text,
      display_name text, avatar_url text, profile_picture text);
  `);
  await db.exec(await read('admin.sql'));
  await db.exec(PLAN_TABLES);
  await db.exec(await read('plan-admin.sql'));
  return db;
}

async function user(db, email) {
  const id = crypto.randomUUID();
  await db.query('insert into auth.users(id, email, email_confirmed_at) values($1, $2, now())', [id, email]);
  await db.query('insert into public.profiles(id, email) values($1, $2)', [id, email]);
  return id;
}

async function as(db, id, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(id ? 'set local role authenticated' : 'set local role anon');
    if (id) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
    return tx.query(sql, params);
  });
}

const OWNER = 'meyigbenee@gmail.com';

test('the owner reads the matrix and the anon key can too, without people', async () => {
  const db = await database();
  const owner = await user(db, OWNER);
  const matrix = (await as(db, owner, 'select public.admin_plan_limits() as m')).rows[0].m;
  assert.equal(matrix.plus.assistantTurnsPerDay, 300);
  assert.equal(matrix.pro.assistantModelTier, 'preferred');
  assert.equal(matrix.free.prioritySupport, false);

  const open = (await as(db, null, 'select public.toolbox_plan_limits() as m')).rows[0].m;
  assert.deepEqual(Object.keys(open).sort(), ['free', 'plus', 'pro']);
  assert.equal(JSON.stringify(open).includes('@'), false);
  await db.close();
});

test('saving limits changes what the plan actually gets, bounded', async () => {
  const db = await database();
  const owner = await user(db, OWNER);
  const saved = (await as(db, owner, 'select public.admin_save_plan_limits($1, $2::jsonb) as m',
    ['plus', JSON.stringify({ assistantTurnsPerDay: 750, cloudStorageMb: 9000, earlyAccess: false })])).rows[0].m;
  assert.equal(saved.plus.assistantTurnsPerDay, 750);
  assert.equal(saved.plus.cloudStorageMb, 9000);
  assert.equal(saved.plus.earlyAccess, false);
  assert.equal(saved.plus.maxUploadMb, 100, 'untouched numbers stay put');

  const clamped = (await as(db, owner, 'select public.admin_save_plan_limits($1, $2::jsonb) as m',
    ['plus', JSON.stringify({ assistantTurnsPerDay: 0, historyDays: 999999 })])).rows[0].m;
  assert.equal(clamped.plus.assistantTurnsPerDay, 1);
  assert.equal(clamped.plus.historyDays, 36500);

  await assert.rejects(as(db, owner, 'select public.admin_save_plan_limits($1, $2::jsonb)', ['gold', '{}']));
  await db.close();
});

test('someone who is not the owner cannot read or change any of it', async () => {
  const db = await database();
  const stranger = await user(db, 'someone@example.com');
  await assert.rejects(as(db, stranger, 'select public.admin_plan_limits()'));
  await assert.rejects(as(db, stranger, 'select public.admin_save_plan_limits($1, $2::jsonb)', ['plus', '{}']));
  await assert.rejects(as(db, stranger, "select public.admin_list_subscribers('', 10, 0)"));
  await assert.rejects(as(db, null, "select public.admin_list_subscribers('', 10, 0)"));
  await db.close();
});

test('comps, extensions and revocations land on the subscription', async () => {
  const db = await database();
  const owner = await user(db, OWNER);
  const person = await user(db, 'student@example.com');

  await as(db, owner, 'select public.admin_grant_plan($1, $2, $3, $4)', [person, 'plus', 'month', null]);
  let row = (await db.query('select * from toolbox_private.subscriptions where user_id = $1', [person])).rows[0];
  assert.equal(row.plan, 'plus');
  assert.equal(row.status, 'active');
  assert.equal(row.admin_override, true);
  assert.ok(new Date(row.current_period_end) > new Date(Date.now() + 28 * 86400000));

  const before = new Date(row.current_period_end).getTime();
  await as(db, owner, 'select public.admin_extend_plan($1, 30)', [person]);
  row = (await db.query('select * from toolbox_private.subscriptions where user_id = $1', [person])).rows[0];
  assert.equal(new Date(row.current_period_end).getTime() - before, 30 * 86400000);

  const listed = (await as(db, owner, "select * from public.admin_list_subscribers('', 50, 0)")).rows;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].email, 'student@example.com');
  assert.equal(listed[0].plan, 'plus');

  await as(db, owner, 'select public.admin_revoke_plan($1)', [person]);
  row = (await db.query('select * from toolbox_private.subscriptions where user_id = $1', [person])).rows[0];
  assert.equal(row.plan, 'free');
  assert.equal(row.status, 'canceled');
  assert.equal(row.admin_override, false);
  const gone = (await as(db, owner, "select * from public.admin_list_subscribers('', 50, 0)")).rows;
  assert.equal(gone.length, 0, 'a revoked plan is not a subscriber any more');

  const events = (await db.query('select event from toolbox_private.subscription_events where user_id = $1', [person])).rows.map(r => r.event);
  assert.deepEqual(events.sort(), ['admin extend', 'admin grant', 'admin revoke']);

  await assert.rejects(as(db, owner, 'select public.admin_grant_plan($1, $2)', [person, 'free']));
  await db.close();
});

test('database limits override the built-in catalog numbers, and clear again', () => {
  resetPlanOverridesForTests();
  assert.equal(entitlementsFor('plus').assistantTurnsPerDay, 300);
  setPlanOverrides({ plus: { assistantTurnsPerDay: 750, earlyAccess: false }, made_up: { assistantTurnsPerDay: 9 }, pro: { nonsense: 1 } });
  assert.equal(entitlementsFor('plus').assistantTurnsPerDay, 750);
  assert.equal(entitlementsFor('plus').earlyAccess, false);
  assert.equal(entitlementsFor('plus').cloudStorageMb, 5000);
  assert.equal(entitlementsFor('pro').assistantTurnsPerDay, 2000);
  assert.equal(entitlementsFor('free').assistantTurnsPerDay, 40);
  resetPlanOverridesForTests();
  assert.equal(entitlementsFor('plus').assistantTurnsPerDay, 300);
});

test('the server picks the limits up from the database function', async () => {
  resetPlanOverridesForTests();
  const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' };
  const applied = await refreshPlanOverrides(env, { force: true, fetcher: async (url) => {
    assert.equal(url, 'https://example.supabase.co/rest/v1/rpc/toolbox_plan_limits');
    return { ok: true, json: async () => ({ pro: { assistantTurnsPerDay: 3210 } }) };
  } });
  assert.equal(applied.pro.assistantTurnsPerDay, 3210);
  assert.equal(entitlementsFor('pro').assistantTurnsPerDay, 3210);

  const nothing = await refreshPlanOverrides({}, { force: true });
  assert.equal(nothing, null);
  resetPlanOverridesForTests();
});
