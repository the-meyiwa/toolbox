-- =============================================================================
-- Migration: 20261230230000_developer_rate_limits.sql
-- Durable cross-edge rate limit buckets for developers.tlbox.app & Developer Gateway
-- =============================================================================
-- Safe, additive, idempotent migration.
-- Stores buckets strictly in toolbox_private (never exposed via public PostgREST).
-- Exposes an atomic fixed-window RPC `public.developer_check_rate_limit`
-- granted only to authenticated & service_role with locked search_path.
-- =============================================================================

begin;

create schema if not exists toolbox_private;
revoke all on schema toolbox_private from public, anon, authenticated;

create table if not exists toolbox_private.developer_rate_limit_buckets (
  bucket_key text not null,
  window_start bigint not null,
  hit_count integer not null default 1 check (hit_count >= 0),
  expires_at timestamptz not null,
  primary key (bucket_key, window_start)
);

create index if not exists idx_dev_rate_limits_expires_at
  on toolbox_private.developer_rate_limit_buckets (expires_at);

create or replace function public.developer_check_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now_epoch bigint := floor(extract(epoch from clock_timestamp()))::bigint;
  v_window integer := greatest(1, least(coalesce(p_window_seconds, 60), 86400));
  v_limit integer := greatest(1, least(coalesce(p_limit, 60), 100000));
  v_window_start bigint := (v_now_epoch / v_window) * v_window;
  v_reset_epoch bigint := v_window_start + v_window;
  v_expires_at timestamptz := to_timestamp(v_reset_epoch + v_window);
  v_count integer;
begin
  if p_bucket_key is null or char_length(trim(p_bucket_key)) = 0 or char_length(p_bucket_key) > 200 then
    raise exception 'Invalid rate limit bucket key';
  end if;

  -- Opportunistic bounded cleanup of expired windows (~5% of calls)
  if random() < 0.05 then
    delete from toolbox_private.developer_rate_limit_buckets
    where expires_at < now();
  end if;

  insert into toolbox_private.developer_rate_limit_buckets (bucket_key, window_start, hit_count, expires_at)
  values (p_bucket_key, v_window_start, 1, v_expires_at)
  on conflict (bucket_key, window_start)
  do update set hit_count = toolbox_private.developer_rate_limit_buckets.hit_count + 1
  returning hit_count into v_count;

  return jsonb_build_object(
    'allowed', v_count <= v_limit,
    'count', v_count,
    'remaining', greatest(0, v_limit - v_count),
    'retry_after_seconds', case when v_count <= v_limit then 0 else greatest(1, (v_reset_epoch - v_now_epoch)::integer) end
  );
end;
$$;

revoke all on function public.developer_check_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.developer_check_rate_limit(text, integer, integer) to authenticated, service_role;

do $$
begin
  if to_regclass('public.loom_schema_migrations') is not null then
    insert into public.loom_schema_migrations (version, description)
    values (
      '20261230230000_developer_rate_limits',
      'Durable Postgres-backed edge rate limiting RPC for Toolbox Developer Platform'
    )
    on conflict (version) do nothing;
  end if;
end $$;

commit;

-- =============================================================================
-- REVERSIBLE ROLLBACK SCRIPT
-- =============================================================================
-- begin;
-- drop function if exists public.developer_check_rate_limit(text, integer, integer);
-- drop table if exists toolbox_private.developer_rate_limit_buckets;
-- commit;
