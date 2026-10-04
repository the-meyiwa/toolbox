// supabase/messaging.sql applied to a real (in-memory) Postgres, then used as three people.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const messaging = fs.readFileSync('supabase/messaging.sql', 'utf8');
const all = fs.readFileSync('supabase/toolbox-all.sql', 'utf8');

// Just enough of Supabase: roles, auth.users/auth.uid(), storage buckets and objects.
const SUPABASE = `
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
`;

async function database() {
  const db = await PGlite.create();
  await db.exec(SUPABASE);
  // The all-in-one first (as in production), minus the extension PGlite does not ship.
  await db.exec(all.replace(/create extension if not exists "uuid-ossp";/, ''));
  await db.exec(messaging);
  return db;
}

const as = (db, userId, fn) => db.transaction(async (tx) => {
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  return fn(tx);
});

async function person(db, name) {
  const id = crypto.randomUUID();
  await db.query('insert into auth.users(id, email) values ($1, $2)', [id, `${name}@example.test`]);
  await db.query('insert into public.profiles(id, email, display_name) values ($1, $2, $3) on conflict (id) do update set display_name = excluded.display_name', [id, `${name}@example.test`, name]);
  return id;
}

const hoursLeft = (row) => (new Date(row.expires_at) - new Date(row.created_at)) / 3600000;

test('messaging.sql: applies after the all-in-one, and both can be re-run in any order', async () => {
  const db = await database();
  await db.exec(messaging);
  await db.exec(all.replace(/create extension if not exists "uuid-ossp";/, ''));
  await db.exec(messaging);
  const { rows } = await db.query("select count(*)::int as n from pg_policies where tablename = 'toolbox_messages'");
  assert.equal(rows[0].n, 3);
  const open = await db.query("select 1 from pg_policies where tablename = 'profiles' and policyname = 'Authenticated users can discover profiles'");
  assert.equal(open.rows.length, 0, 're-running the all-in-one does not reopen every profile');
});

test('messaging.sql: chats, the 1 hour setting, privacy, polls, typing and adding a person', async () => {
  const db = await database();
  const ada = await person(db, 'ada'), tunde = await person(db, 'tunde'), chi = await person(db, 'chi');

  const conv = (await as(db, ada, tx => tx.query('select public.get_or_create_direct_conversation($1) as id', [tunde]))).rows[0].id;
  assert.equal((await as(db, tunde, tx => tx.query('select public.get_or_create_direct_conversation($1) as id', [ada]))).rows[0].id, conv, 'one direct chat per pair');

  const send = (who, body, extra = {}) => as(db, who, tx => tx.query(
    `insert into public.toolbox_messages(conversation_id, sender_id, body, kind, payload, expires_at)
     values ($1, $2, $3, $4, $5, $6) returning *`,
    [conv, who, body, extra.kind || 'text', JSON.stringify(extra.payload || {}), extra.expires || null]));

  // How long it lives online: what the app asks for, never more than 24 hours.
  const hour = (await send(ada, 'gone in an hour', { expires: new Date(Date.now() + 3600000).toISOString() })).rows[0];
  assert.ok(Math.abs(hoursLeft(hour) - 1) < 0.01, `1 hour setting kept (${hoursLeft(hour)})`);
  const greedy = (await send(ada, 'asks for two days', { expires: new Date(Date.now() + 48 * 3600000).toISOString() })).rows[0];
  assert.ok(Math.abs(hoursLeft(greedy) - 24) < 0.01, 'capped at 24 hours');
  const plain = (await as(db, tunde, tx => tx.query('insert into public.toolbox_messages(conversation_id, sender_id, body) values ($1, $2, $3) returning *', [conv, tunde, 'default']))).rows[0];
  assert.ok(Math.abs(hoursLeft(plain) - 24) < 0.01, 'default 24 hours');

  // Members read; outsiders see nothing and cannot post.
  assert.equal((await as(db, tunde, tx => tx.query('select * from public.toolbox_messages'))).rows.length, 3);
  assert.equal((await as(db, chi, tx => tx.query('select * from public.toolbox_messages'))).rows.length, 0);
  await assert.rejects(() => as(db, chi, tx => tx.query('insert into public.toolbox_messages(conversation_id, sender_id, body) values ($1, $2, $3)', [conv, chi, 'hi'])), /row-level security/);
  await assert.rejects(() => send(tunde, 'pretending', {}).then(() => as(db, tunde, tx => tx.query('insert into public.toolbox_messages(conversation_id, sender_id, body) values ($1, $2, $3)', [conv, ada, 'as ada']))), /row-level security/);
  // Sent text cannot be edited.
  await assert.rejects(() => as(db, ada, tx => tx.query('update public.toolbox_messages set body = $1 where id = $2', ['edited', hour.id])), /permission denied/);

  // The chat list hides emails; the profile table itself is not readable by others.
  const list = (await as(db, ada, tx => tx.query('select * from public.list_my_conversations()'))).rows;
  assert.equal(list.length, 1);
  assert.equal(list[0].other_email, null);
  assert.equal(list[0].other_name, 'tunde');
  const found = (await as(db, ada, tx => tx.query("select * from public.search_message_profiles('tun')"))).rows;
  assert.deepEqual(found.map(r => [r.display_name, r.email]), [['tunde', null]]);

  // Polls: concurrent-safe server vote; voting again takes it back.
  const poll = (await send(ada, 'Lunch?', { kind: 'poll', payload: { question: 'Lunch?', options: [{ text: 'Jollof', voters: [] }, { text: 'Suya', voters: [] }] } })).rows[0];
  const voted = (await as(db, tunde, tx => tx.query('select public.vote_poll($1, 0) as p', [poll.id]))).rows[0].p;
  assert.deepEqual(voted.options.map(o => o.voters), [[tunde], []]);
  const undone = (await as(db, tunde, tx => tx.query('select public.vote_poll($1, 0) as p', [poll.id]))).rows[0].p;
  assert.deepEqual(undone.options.map(o => o.voters), [[], []]);
  await assert.rejects(() => as(db, chi, tx => tx.query('select public.vote_poll($1, 0)', [poll.id])), /no longer available/);

  // Typing: visible to the other member while live.
  await as(db, ada, tx => tx.query('select public.set_message_typing($1, true)', [conv]));
  assert.equal((await as(db, tunde, tx => tx.query('select user_id from public.toolbox_message_typing'))).rows[0].user_id, ada);

  // Adding a person: everyone must agree; claimed approvals in the payload do not count.
  const req = (await send(ada, 'Add chi', { kind: 'participant_request', payload: { target_id: chi, target_name: 'chi', approvals: [ada, tunde] } })).rows[0];
  assert.deepEqual(req.payload.approvals, [ada], 'only the sender counts at first');
  assert.equal((await as(db, ada, tx => tx.query('select public.approve_conversation_participant($1) as ok', [req.id]))).rows[0].ok, false);
  assert.equal((await as(db, tunde, tx => tx.query('select public.approve_conversation_participant($1) as ok', [req.id]))).rows[0].ok, true);
  assert.equal((await as(db, chi, tx => tx.query('select * from public.toolbox_messages'))).rows.length > 0, true, 'chi now reads the chat');

  // Signed-out visitors can call none of it.
  await assert.rejects(() => db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select * from public.list_my_conversations()'); }), /permission denied/);
});
