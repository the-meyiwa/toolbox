import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('Files SQL enforces account ownership, atomic revisions and idempotent retries',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
      create table saved_artifacts(id text primary key,user_id uuid not null,name text not null,kind text not null,storage_url text,payload jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      select set_config('request.uid','00000000-0000-0000-0000-000000000001',false);`);
    await db.exec(await readFile(new URL('../../supabase/files.sql',import.meta.url),'utf8'));
    const save=(revision,ticket)=>db.query(`select save_online_file('file-1',$1,'same.txt','text','object-address',$2::jsonb) as file`,[revision,JSON.stringify({syncTicket:ticket,contentVersion:ticket})]);
    const initial=(await save(null,'one')).rows[0].file;
    const retried=(await save(null,'one')).rows[0].file;
    assert.equal(retried.updated_at,initial.updated_at);
    await assert.rejects(()=>save(null,'two'),error=>error.code==='PT409');
    const updated=(await save(initial.updated_at,'two')).rows[0].file;
    assert.notEqual(updated.updated_at,initial.updated_at);
    await assert.rejects(()=>save(initial.updated_at,'three'),error=>error.code==='PT409');
    await assert.rejects(()=>db.query("update saved_artifacts set name='Bypass.txt' where id='file-1'"),error=>error.code==='PT409');
    await db.exec(`select set_config('request.uid','00000000-0000-0000-0000-000000000002',false)`);
    await assert.rejects(()=>save(updated.updated_at,'four'),error=>error.code==='42501');
    assert.equal((await db.query('select count(*)::int as n from saved_artifacts')).rows[0].n,1);
  } finally {await db.close();}
});
