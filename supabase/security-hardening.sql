-- Apply after toolbox-all.sql (or schema/setup.sql), supporters.sql and mail_accounts.sql.
-- Rerunnable. This changes access policies; it does not delete user content.
begin;

-- Messages (profile search, conversation functions, message rules,
-- attachments) is hardened in messaging.sql itself.

-- Stop public downloads of stored files.
update storage.buckets set public=false where id='toolbox-files';

-- Earlier setup scripts granted EXECUTE on every routine, including service-only
-- payment functions. Revoke those grants.
do $$ declare fn record; begin
  for fn in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('confirm_toolbox_contribution','claim_toolbox_contribution','handle_new_user')
  loop execute format('revoke all on function %s from public, anon, authenticated',fn.signature); end loop;
end $$;
alter function public.handle_new_user() set search_path=public;
drop trigger if exists on_auth_user_auto_confirm on auth.users;
commit;
notify pgrst, 'reload schema';
