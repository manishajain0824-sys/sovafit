-- Push notifications on Android (Android plan, Phase B, task B1): a device is now 'ios' (APNs token) or 'android'
-- (FCM registration token). Additive and backward compatible:
--
-- * push_devices.platform accepts 'android'. The token rule is per platform: iOS keeps the lower-case hex rule; an FCM
--   token is opaque, so only its character class and a generous length are checked, and it is stored verbatim
--   (upper case and colons included). The platform says which transport a token belongs to (ios = APNs, android =
--   FCM), so there is no separate "kind" column.
-- * register_push_device gains p_platform (default 'ios'): builds already in the field send 2-4 named arguments and
--   keep registering as iOS. A token never changes platform (refused). Install-secret rules are unchanged.
-- * push_user_context: tokens/builds stay iOS-only, and Android devices come back in the new columns
--   android_tokens/android_builds. A send-push deployed before the FCM change reads only tokens/builds, so it can
--   never send an FCM token to Apple, get BadDeviceToken and delete it: safe in any deploy order.
-- * push_sender_state caches the FCM OAuth access token (service role only, like the APNs columns).
-- * admin_client's device list includes the platform.
-- finish_push_batch is unchanged (dead tokens are deleted by value, whatever their platform).

-- 1. Devices ----------------------------------------------------------------------------------------------------------

alter table public.push_devices drop constraint push_devices_token_check;
alter table public.push_devices drop constraint push_devices_platform_check;
alter table public.push_devices
  add constraint push_devices_platform_check check (platform in ('ios', 'android')),
  add constraint push_devices_token_check check (
    (platform = 'ios' and token ~ '^[0-9a-f]{64,200}$')
    -- Postgres caps a regex repetition count at 255, so the length is checked apart.
    or (platform = 'android' and token ~ '^[A-Za-z0-9_:-]+$' and char_length(token) between 100 and 4096)
  );
-- Column privileges unchanged: authenticated already selects (token, user_id, platform, app_version, created_at,
-- updated_at, app_build) on its own rows (RLS push_devices_select_own); never secret_hash; writes only through the
-- functions below.

drop function public.register_push_device(text, text, text, integer);

create function public.register_push_device(p_token text, p_app_version text, p_secret text default null,
  p_app_build integer default null, p_platform text default 'ios')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_row public.push_devices%rowtype;
  v_build integer := case when p_app_build > 0 then p_app_build end;
  v_platform text := coalesce(p_platform, 'ios');
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if v_platform not in ('ios', 'android') then
    raise exception 'unknown platform' using errcode = '22023';
  end if;
  if p_secret is not null then
    if p_secret !~ '^[A-Za-z0-9_-]{32,128}$' then
      raise exception 'bad device secret' using errcode = '22023';
    end if;
    v_hash := encode(pg_catalog.sha256(convert_to(p_secret, 'UTF8')), 'hex');
  end if;

  for v_try in 1..2 loop
    select * into v_row from public.push_devices d where d.token = p_token for update;
    exit when found;
    insert into public.push_devices (token, user_id, app_version, secret_hash, app_build, platform)
    values (p_token, v_uid, p_app_version, v_hash, v_build, v_platform)
    on conflict (token) do nothing;
    if found then
      return;
    end if;
  end loop;
  if v_row.token is null then
    raise exception 'could not register the push token, try again' using errcode = '40001';
  end if;

  if v_row.platform <> v_platform then
    -- APNs and FCM tokens never overlap; a mismatch is a bug or a forged call. Never move a token between transports.
    raise exception 'this push token belongs to another platform' using errcode = '22023';
  end if;

  if v_row.user_id = v_uid then
    -- Already the caller's: refresh it, and record (or renew) the secret when one is sent.
    update public.push_devices
    set app_version = p_app_version, app_build = v_build, secret_hash = coalesce(v_hash, secret_hash), updated_at = now()
    where token = p_token;
  elsif v_hash is not null and v_row.secret_hash = v_hash then
    -- The same install proving itself: the phone changed hands.
    update public.push_devices
    set user_id = v_uid, app_version = p_app_version, app_build = v_build, updated_at = now()
    where token = p_token;
  else
    -- Someone else's token: wrong secret, no secret, or a row that has none yet.
    raise exception 'this push token belongs to another device' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.register_push_device(text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.register_push_device(text, text, text, integer, text) to authenticated;

-- 2. Sender context ---------------------------------------------------------------------------------------------------

-- As in 20261121008000_client_tasks.sql, but tokens/builds are iOS devices only; Android devices come back in
-- android_tokens/android_builds (same order rule: newest first, then token).
drop function public.push_user_context(uuid[]);
create function public.push_user_context(p_user_ids uuid[])
returns table (user_id uuid, prefs jsonb, time_zone text, badge integer, tokens text[], builds integer[],
  android_tokens text[], android_builds integer[])
language sql stable security definer set search_path = '' as $$
  select u.id,
    (select to_jsonb(np) - 'user_id' - 'updated_at' from public.notification_prefs np where np.user_id = u.id),
    coalesce((
      select public.client_zone(u.id, m.workspace_id) from public.workspace_members m
      where m.user_id = u.id and m.role = 'client'
      order by m.created_at, m.workspace_id
      limit 1
    ), 'UTC'),
    public.push_badge_count(u.id),
    coalesce((select array_agg(d.token order by d.updated_at desc, d.token) from public.push_devices d
      where d.user_id = u.id and d.platform = 'ios'), '{}'::text[]),
    coalesce((select array_agg(d.app_build order by d.updated_at desc, d.token) from public.push_devices d
      where d.user_id = u.id and d.platform = 'ios'), '{}'::integer[]),
    coalesce((select array_agg(d.token order by d.updated_at desc, d.token) from public.push_devices d
      where d.user_id = u.id and d.platform = 'android'), '{}'::text[]),
    coalesce((select array_agg(d.app_build order by d.updated_at desc, d.token) from public.push_devices d
      where d.user_id = u.id and d.platform = 'android'), '{}'::integer[])
  from (select distinct x as id from unnest(p_user_ids) x where x is not null) u;
$$;
revoke execute on function public.push_user_context(uuid[]) from public, anon, authenticated;
grant execute on function public.push_user_context(uuid[]) to service_role;

-- 3. Sender state: the cached FCM HTTP v1 access token (Google rate-limits minting; runs are every minute), its
-- expiry, and the service-account key id that minted it (a rotated key never reuses the old key's token). -----------

alter table public.push_sender_state
  add column fcm_access_token text,
  add column fcm_token_expires_at timestamptz,
  add column fcm_key_id text;
-- Table-level grants (service_role only) and RLS with no policies already cover the new columns. Re-stated so a
-- future default-privilege change can't widen them.
revoke all on table public.push_sender_state from anon, authenticated;

-- 4. Admin: the device list names each device's platform. As in 20261120000100_admin_truthful.sql otherwise.
create or replace function public.admin_client(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.admin_role;
  v_user auth.users%rowtype;
  v_member public.workspace_members%rowtype;
begin
  v_role := private.admin_require('readonly');
  select * into v_user from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'admin: no such user' using errcode = 'P0002';
  end if;
  select * into v_member from public.workspace_members m
  where m.user_id = p_user_id and m.role = 'client'
  order by m.created_at desc limit 1;

  return jsonb_build_object(
    'user_id', p_user_id,
    'name', private.admin_name(p_user_id),
    'email', private.admin_email_for(v_role, v_user.email::text),
    'workspace_id', v_member.workspace_id,
    'coach', (
      select jsonb_build_object('user_id', o.user_id, 'name', private.admin_name(o.user_id))
      from public.workspace_members o
      where o.workspace_id = v_member.workspace_id and o.role = 'owner'
      limit 1),
    'joined_at', v_member.created_at,
    'email_confirmed', v_user.email_confirmed_at is not null,
    'last_sign_in_at', v_user.last_sign_in_at,
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('app_version', d.app_version, 'platform', d.platform, 'last_seen_at', d.updated_at) order by d.updated_at desc)
      from public.push_devices d where d.user_id = p_user_id), '[]'::jsonb),
    'notifications_on', private.admin_notifications_on(p_user_id),
    'last_sync_at', greatest(
      (select max(l.last_activity_at) from public.workout_logs l
       where l.client_id = p_user_id and l.logged_by = l.client_id),
      (select max(ml.updated_at) from public.meals ml where ml.client_id = p_user_id),
      (select max(bm.updated_at) from public.body_metrics bm
       where bm.client_id = p_user_id and bm.entered_by_role = 'client')),
    'push_errors', coalesce((
      select jsonb_agg(jsonb_build_object('at', o.created_at, 'type', o.type, 'outcome', o.outcome,
          'error', case when o.outcome = 'failed' then o.last_error end) order by o.created_at desc)
      from public.push_outbox o
      where o.user_id = p_user_id and o.outcome in ('no_device', 'expired', 'failed')
        and o.created_at >= now() - interval '7 days'), '[]'::jsonb),
    'removed', case when v_member.user_id is null then (
      select jsonb_build_object('workspace_id', pc.workspace_id, 'workspace_name', w.name, 'removed_at', pc.removed_at,
        'email', private.admin_email_for(v_role, pc.email), 'first_name', pc.first_name, 'last_name', pc.last_name)
      from public.past_clients pc join public.workspaces w on w.id = pc.workspace_id
      where pc.user_id = p_user_id
      order by pc.removed_at desc limit 1) end
  );
end;
$$;
