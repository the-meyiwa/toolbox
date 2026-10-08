import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
const one = '00000000-0000-4000-8000-000000000001', two = '00000000-0000-4000-8000-000000000002';
test('workspace versions, ownership, tombstones and authenticated metadata search', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create table public.saved_artifacts(id text primary key,user_id uuid,name text,kind text,from_tool text,storage_url text,updated_at timestamptz default now());
      insert into auth.users values('${one}','first@real.dev',now()),('${two}','second@real.dev',now());`);
    await db.exec(await readFile('supabase/workspace.sql', 'utf8'));
    await db.exec(await readFile('supabase/workspace-search.sql', 'utf8'));
    await db.query("select set_config('test.uid',$1,false)", [one]);
    const save = async (version, path = `/api/storage/objects/toolbox-work/${one}/study/first.json`, deleted = false) => (await db.query('select save_workspace_item($1,$2,$3,$4,$5,$6) as item', ['study', 'session', 'Physics lecture', path, version, deleted])).rows[0].item;
    assert.equal((await save(0)).revision, 1);
    await assert.rejects(save(0), /changed on another device/);
    assert.equal((await save(1)).revision, 2);
    await assert.rejects(save(2, `/api/storage/objects/toolbox-work/${two}/stolen.json`), /Invalid object owner/);
    assert.equal((await db.query("select * from search_workspace('physics')")).rows.length, 1);
    await db.query("select set_config('test.uid',$1,false)", [two]);
    assert.equal((await db.query("select * from search_workspace('physics')")).rows.length, 0);
    await db.query("select set_config('test.uid',$1,false)", [one]);
    assert.equal((await save(2, '', true)).deleted, true);
    assert.equal((await db.query("select * from search_workspace('physics')")).rows.length, 0);
    await db.exec('set role authenticated');
    await assert.rejects(db.query("update workspace_items set title='forged'"), /permission denied/);
  } finally { await db.close(); }
});
test('durable tasks are idempotent, leased, recoverable, bounded and cancellable only by their owner', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema toolbox_private;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create table toolbox_private.admin_owners(email text primary key);
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      insert into auth.users values('${one}','first@real.dev',now()),('${two}','second@real.dev',now());`);
    await db.exec(await readFile('supabase/assistant-tasks.sql', 'utf8'));
    await db.query("select set_config('test.uid',$1,false)", [one]);
    const enqueue = async key => (await db.query("select enqueue_assistant_task('Research solar panels',$1) as task", [key])).rows[0].task;
    const task = await enqueue('same-request');
    assert.equal((await enqueue('same-request')).id, task.id);
    await enqueue('second-request');
    await assert.rejects(enqueue('third-request'), /Two research tasks/);
    const claimed = (await db.query('select claim_assistant_task() as task')).rows[0].task;
    assert.equal(claimed.status, 'running'); assert.equal(claimed.attempts, 1); assert.ok(claimed.lease);
    await db.query("select set_config('test.uid',$1,false)", [two]);
    assert.equal((await db.query('select cancel_assistant_task($1) as cancelled', [task.id])).rows[0].cancelled, false);
    await db.query('update assistant_tasks set lease_until=now()-interval \'1 minute\' where id=$1', [claimed.id]);
    const recovered = (await db.query('select claim_assistant_task() as task')).rows[0].task;
    assert.equal(recovered.id, claimed.id); assert.equal(recovered.attempts, 2); assert.notEqual(recovered.lease, claimed.lease);
    await db.query("select set_config('test.uid',$1,false)", [one]);
    assert.equal((await db.query('select cancel_assistant_task($1) as cancelled', [task.id])).rows[0].cancelled, true);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select claim_assistant_task()'), /permission denied/);
  } finally { await db.close(); }
});
