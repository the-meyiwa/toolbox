import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Community database: curated access, storage boundaries and publication isolation', async t => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create schema storage; create schema toolbox_private;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,storage,toolbox_private to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create table public.profiles(id uuid primary key references auth.users(id),email text,display_name text,username text,profile_picture text default 'default',avatar_url text,updated_at timestamptz default now());
    alter table public.profiles enable row level security;
    grant select,insert,update on public.profiles to authenticated;
    create policy own_profile on public.profiles to authenticated using(id=auth.uid()) with check(id=auth.uid());
    create function toolbox_private.is_admin_owner() returns boolean language sql security definer as $$select exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null and email in ('meyigbenee@gmail.com','meyigbenee@icloud.com','laoluwaabiodun1@gmail.com'))$$;
    create function toolbox_private.require_owner() returns void language plpgsql security definer as $$begin if not toolbox_private.is_admin_owner() then raise exception 'Owner only' using errcode='42501'; end if; end$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated;
    -- Deliberately broad legacy policy: the new restrictive boundary must still win.
    create policy legacy_broad_storage on storage.objects to authenticated using(true) with check(true);`);
  const migration = await readFile(new URL('../../supabase/community-library.sql', import.meta.url), 'utf8');
  await db.exec(migration); await db.exec(migration);
  const users = {};
  for (const [name,email,verified] of [['gmail','meyigbenee@gmail.com',true],['icloud','meyigbenee@icloud.com',true],['third','laoluwaabiodun1@gmail.com',true],['writer','writer@example.com',true],['reader','reader@example.com',true],['unverified','MEYIGBENEE@gmail.com',false]]) {
    users[name] = randomUUID();
    await db.query('insert into auth.users values($1,$2,$3)',[users[name],email,verified?new Date():null]);
    await db.query('insert into public.profiles(id,email,display_name) values($1,$2,$3)',[users[name],email,name]);
  }
  const as = (who, sql, args=[]) => db.transaction(async tx => {
    await tx.exec(`set local role ${who?'authenticated':'anon'}`);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[users[who]||'']);
    return (await tx.query(sql,args)).rows;
  });
  const rpc = async (who,name,args=[]) => (await as(who,`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as value`,args))[0].value;
  let avatar, book, chapter;
  await t.test('only the verified Gmail/iCloud pair can upload or assign; broad legacy storage cannot bypass it', async () => {
    for (const who of ['third','writer','reader','unverified']) {
      await assert.rejects(as(who,"insert into storage.objects(bucket_id,name) values('toolbox-avatars',$1)",[`${users[who]}/${randomUUID()}.webp`]));
      await assert.rejects(rpc(who,'assign_user_avatar',[randomUUID(),users.writer,'x','Image','','https://x']));
    }
    for (const who of ['gmail','icloud']) {
      const id=randomUUID(),path=`${users[who]}/${id}.webp`;
      await as(who,"insert into storage.objects(bucket_id,name) values('toolbox-avatars',$1)",[path]);
      await rpc(who,'assign_user_avatar',[id,users.writer,path,'Quiet shape','A small beginning',`https://ssoruyruzbvgyondxlgj.supabase.co/storage/v1/object/public/toolbox-avatars/${path}`]);
      avatar=id;
    }
    assert.equal((await rpc('writer','list_assigned_avatars',[users.writer])).length,2);
    await assert.rejects(rpc('reader','list_assigned_avatars',[users.writer]));
    await assert.rejects(as('writer','select * from public.curated_avatars'));
    await assert.rejects(as('writer',"update storage.objects set name='hijack' where bucket_id='toolbox-avatars' returning *").then(rows=>{if(!rows.length)throw Error('blocked');}));
  });
  await t.test('selection cannot steal an assignment or set an arbitrary URL; revocation resets current identity', async () => {
    const selected=await rpc('writer','select_profile_avatar',['assigned:'+avatar]);
    assert.match(selected.avatar_url,/toolbox-avatars/);
    await assert.rejects(rpc('reader','select_profile_avatar',['assigned:'+avatar]));
    await as('reader',"update public.profiles set avatar_url='https://unapproved/image',profile_picture='custom' where id=auth.uid()");
    assert.equal((await as('reader','select avatar_url from public.profiles where id=auth.uid()'))[0].avatar_url,null);
    await rpc('gmail','revoke_assigned_avatar',[avatar]);
    assert.equal((await as('writer','select profile_picture from public.profiles where id=auth.uid()'))[0].profile_picture,'default');
    await assert.rejects(rpc('writer','select_profile_avatar',['assigned:'+avatar]));
  });
  await t.test('drafts stay private; publication creates an explicit immutable snapshot until republished', async () => {
    book=await rpc('writer','save_library_book',[null,'A quiet book','A story','Fiction',null]);
    chapter=await rpc('writer','save_library_chapter',[book.id,null,'First light','Published opening',null]);
    assert.equal((await rpc(null,'list_library_books',['',false,0,24])).length,0);
    await assert.rejects(rpc('reader','get_library_chapter',[chapter.id,true]));
    await assert.rejects(rpc('reader','get_library_chapter',[chapter.id,false]));
    await rpc('writer','publish_library_chapter',[chapter.id,chapter.revision,true]);
    assert.equal((await rpc(null,'get_library_chapter',[chapter.id,false])).body,'Published opening');
    chapter={...chapter,...await rpc('writer','save_library_chapter',[book.id,chapter.id,'Private rewrite','Secret unfinished edit',chapter.revision])};
    assert.equal((await rpc(null,'get_library_chapter',[chapter.id,false])).body,'Published opening');
    assert.equal((await rpc('writer','get_library_chapter',[chapter.id,true])).body,'Secret unfinished edit');
    await assert.rejects(rpc('writer','save_library_chapter',[book.id,chapter.id,'Collision','old',1]),{code:'40001'});
    await assert.rejects(rpc('reader','save_library_chapter',[book.id,chapter.id,'Stolen','edit',chapter.revision]));
    assert.equal((await rpc(null,'list_library_books',['Secret unfinished',false,0,24])).length,0);
    await rpc('writer','select_profile_avatar',['Lara.jpg']);
    assert.equal((await rpc(null,'get_library_book',[book.id])).author.profile_picture,'Lara.jpg');
  });
  await t.test('reporting and owner hide/restore enforce the same visibility boundary', async () => {
    await rpc('reader','report_library_book',[book.id,'Review this chapter']);
    await assert.rejects(rpc('reader','moderate_library_book',[book.id,true,'not allowed']));
    await rpc('third','moderate_library_book',[book.id,true,'Owner review']);
    assert.equal((await rpc(null,'list_library_books',['',false,0,24])).length,0);
    await assert.rejects(rpc(null,'get_library_chapter',[chapter.id,false]));
    assert.equal((await rpc('writer','get_library_chapter',[chapter.id,true])).body,'Secret unfinished edit');
    await rpc('gmail','moderate_library_book',[book.id,false,'']);
    assert.equal((await rpc(null,'list_library_books',['',false,0,24])).length,1);
    await rpc('writer','publish_library_chapter',[chapter.id,chapter.revision,false]);
    await assert.rejects(rpc(null,'get_library_chapter',[chapter.id,false]));
  });
});
