-- Additive migration: atomic, account-owned Files writes with optimistic concurrency.
-- Apply after the existing saved_artifacts schema. Existing IDs and rows remain intact.
create or replace function public.save_online_file(
  p_id text, p_expected_updated_at timestamptz, p_name text,
  p_kind text, p_storage_url text, p_payload jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare current_file public.saved_artifacts; saved public.saved_artifacts;
begin
  if auth.uid() is null then raise exception 'Sign in to save files' using errcode = '42501'; end if;
  if length(p_id) not between 1 and 200 or length(p_name) not between 1 and 255 then
    raise exception 'Invalid file identity or name' using errcode = '22023';
  end if;
  -- Serialize creates as well as updates. RLS remains the access boundary.
  perform pg_advisory_xact_lock(hashtextextended(p_id, 0));
  perform set_config('toolbox.files_write_id',p_id,true);
  select * into current_file from public.saved_artifacts where id = p_id for update;
  if found then
    if current_file.user_id <> auth.uid() then raise exception 'File unavailable' using errcode = '42501'; end if;
    -- Retrying the same upload after a lost response must not perform another write.
    if p_payload->>'syncTicket' is not null and current_file.payload->>'syncTicket' = p_payload->>'syncTicket' then
      return to_jsonb(current_file);
    end if;
    if p_expected_updated_at is null or current_file.updated_at <> p_expected_updated_at then
      raise sqlstate 'PT409' using message = 'This file changed on another device';
    end if;
    update public.saved_artifacts set name=p_name, kind=p_kind, storage_url=p_storage_url,
      payload=p_payload, updated_at=clock_timestamp() where id=p_id returning * into saved;
  else
    if p_expected_updated_at is not null then raise sqlstate 'PT409' using message = 'This file was removed'; end if;
    insert into public.saved_artifacts(id,user_id,name,kind,storage_url,payload)
      values(p_id,auth.uid(),p_name,p_kind,p_storage_url,p_payload) returning * into saved;
  end if;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.save_online_file(text,timestamptz,text,text,text,jsonb) from public, anon;
grant execute on function public.save_online_file(text,timestamptz,text,text,text,jsonb) to authenticated;

-- Older clients may still POST directly. Once a file uses the new contract,
-- prevent those writes from bypassing revision checks. Legacy rows stay usable.
create or replace function public.guard_online_file_revision() returns trigger
language plpgsql set search_path=public as $$
begin
  if old.payload->>'contentVersion' is not null and
     current_setting('toolbox.files_write_id',true) is distinct from old.id then
    raise sqlstate 'PT409' using message='Use the versioned Files save action';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_online_file_revision on public.saved_artifacts;
create trigger guard_online_file_revision before update on public.saved_artifacts
for each row execute function public.guard_online_file_revision();
