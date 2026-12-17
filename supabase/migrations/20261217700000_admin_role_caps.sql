-- Admin redesign P3a: admin functions ask for a capability instead of a minimum role. Behaviour is unchanged: the
-- seed below is today's rank rule written out. Only the gate line of each function changes.
-- private.admin_require(rank) stays, with no callers, for rollback; it is dropped before any new role is added.

create table private.admin_role_caps (
  role public.admin_role not null,
  cap text not null check (cap ~ '^[a-z_]+\.[a-z_]+$'),
  primary key (role, cap)
);
-- Changed only by a migration: no policies, no grants, no function writes it.
alter table private.admin_role_caps enable row level security;
revoke all on private.admin_role_caps from public, anon, authenticated, service_role;

insert into private.admin_role_caps (role, cap) values
  ('owner', 'overview.read'),
  ('owner', 'health.read'),
  ('owner', 'people.read'),
  ('owner', 'logs.read'),
  ('owner', 'billing.status'),
  ('owner', 'billing.money'),
  ('owner', 'audit.read'),
  ('owner', 'invites.manage'),
  ('owner', 'people.act'),
  ('owner', 'people.move'),
  ('owner', 'people.view_as'),
  ('owner', 'health.run'),
  ('owner', 'email.unmasked'),
  ('owner', 'audit.read_all'),
  ('owner', 'admins.manage'),
  ('owner', 'coaches.manage'),
  ('owner', 'two_step.reset'),
  ('support', 'overview.read'),
  ('support', 'health.read'),
  ('support', 'people.read'),
  ('support', 'logs.read'),
  ('support', 'billing.status'),
  ('support', 'billing.money'),
  ('support', 'audit.read'),
  ('support', 'invites.manage'),
  ('support', 'people.act'),
  ('support', 'people.move'),
  ('support', 'people.view_as'),
  ('support', 'health.run'),
  ('support', 'email.unmasked'),
  ('readonly', 'overview.read'),
  ('readonly', 'health.read'),
  ('readonly', 'people.read'),
  ('readonly', 'logs.read'),
  ('readonly', 'billing.status'),
  ('readonly', 'billing.money');

-- Created after the seed: every later change is recorded. admin_id zero = changed outside the admin site.
create function private.admin_role_caps_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r private.admin_role_caps := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.admin_audit_log (admin_id, action, details)
  values (coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'), 'admin.caps_changed',
    jsonb_build_object('role', r.role, 'cap', r.cap, 'op', lower(tg_op), 'db_user', session_user)
      || case when tg_op = 'UPDATE' then jsonb_build_object('old_role', old.role, 'old_cap', old.cap) else '{}'::jsonb end);
  return null;
end;
$$;
revoke all on function private.admin_role_caps_audit() from public, anon, authenticated;
create trigger admin_role_caps_audit after insert or update or delete on private.admin_role_caps
for each row execute function private.admin_role_caps_audit();

create function private.admin_role_has(p_role public.admin_role, p_cap text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.admin_role_caps c where c.role = p_role and c.cap = p_cap);
$$;

-- Like private.admin_require: same checks and errors. An unknown capability is refused.
create function private.admin_require_cap(p_cap text)
returns public.admin_role
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.admin_role;
begin
  select a.role into v_role from public.admin_users a where a.user_id = auth.uid();
  if v_role is null or not private.admin_role_has(v_role, p_cap) or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'admin: not authorised' using errcode = '42501';
  end if;
  if not private.admin_secure_session() then
    raise exception 'admin: sign in again' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

-- For the service-role functions, which get the admin's id from the Edge Function.
create function private.admin_require_cap_for(p_admin uuid, p_cap text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.admin_users a where a.user_id = p_admin and private.admin_role_has(a.role, p_cap)) then
    raise exception 'admin: not authorised' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.admin_role_has(public.admin_role, text), private.admin_require_cap(text),
  private.admin_require_cap_for(uuid, text) from public, anon, authenticated;

create or replace function private.admin_email_for(p_role public.admin_role, p_email text)
returns text
language sql
stable
set search_path = ''
as $$
  select case when private.admin_role_has(p_role, 'email.unmasked') then p_email else private.admin_mask_email(p_email) end;
$$;

-- The functions below are copied from their latest definitions. create or replace keeps their grants.

CREATE OR REPLACE FUNCTION public.admin_owner_overview(p_show_test boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_week timestamptz;
  v_last timestamptz;
  v_min integer;
  v_push_at timestamptz;
  v_push_status text;
begin
  perform private.admin_require_cap('overview.read');
  v_week := private.admin_week_start();
  v_last := v_week - interval '7 days';
  select c.ios_min_build into v_min from public.app_config c limit 1;

  select d.start_time, d.status into v_push_at, v_push_status
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
  where j.jobname = 'push-send'
  order by d.start_time desc
  limit 1;

  return jsonb_build_object(
    'growth', jsonb_build_object(
      'new_coaches', (select jsonb_build_object(
          'this_week', count(*) filter (where c.joined >= v_week),
          'last_week', count(*) filter (where c.joined >= v_last and c.joined < v_week))
        from (select m.user_id, min(m.created_at) as joined from public.workspace_members m
              where m.role in ('owner', 'staff') and private.admin_ws_counts(m.workspace_id, p_show_test)
              group by m.user_id) c),
      'clients_added', (select jsonb_build_object(
          'this_week', count(*) filter (where m.created_at >= v_week),
          'last_week', count(*) filter (where m.created_at >= v_last and m.created_at < v_week))
        from public.workspace_members m
        where m.role = 'client' and m.created_at >= v_last and private.admin_ws_counts(m.workspace_id, p_show_test)),
      'invites_sent', (select jsonb_build_object(
          'this_week', count(*) filter (where i.created_at >= v_week),
          'last_week', count(*) filter (where i.created_at >= v_last and i.created_at < v_week))
        from public.client_invites i
        where i.created_at >= v_last and private.admin_ws_counts(i.workspace_id, p_show_test)),
      'invites_joined', (select jsonb_build_object(
          'this_week', count(*) filter (where i.accepted_at >= v_week),
          'last_week', count(*) filter (where i.accepted_at >= v_last and i.accepted_at < v_week))
        from public.client_invites i
        where i.accepted_at >= v_last and private.admin_ws_counts(i.workspace_id, p_show_test))),
    'usage', jsonb_build_object(
      'workouts', (select jsonb_build_object(
          'this_week', count(*) filter (where l.finished_at >= v_week),
          'last_week', count(*) filter (where l.finished_at >= v_last and l.finished_at < v_week))
        from public.workout_logs l
        where l.status = 'completed' and l.finished_at >= v_last and private.admin_ws_counts(l.workspace_id, p_show_test)),
      'meals', (select jsonb_build_object(
          'this_week', count(*) filter (where ml.eaten_at >= v_week),
          'last_week', count(*) filter (where ml.eaten_at >= v_last and ml.eaten_at < v_week))
        from public.meals ml
        where ml.eaten_at >= v_last and private.admin_ws_counts(ml.workspace_id, p_show_test)),
      'metrics', (select jsonb_build_object(
          'this_week', count(*) filter (where bm.created_at >= v_week),
          'last_week', count(*) filter (where bm.created_at >= v_last and bm.created_at < v_week),
          'apple_health_this_week', count(*) filter (where bm.created_at >= v_week and bm.source = 'apple_health'))
        from public.body_metrics bm
        where bm.created_at >= v_last and private.admin_ws_counts(bm.workspace_id, p_show_test)),
      'new_connections', (select jsonb_build_object(
          'this_week', count(*) filter (where f.first_at >= v_week),
          'last_week', count(*) filter (where f.first_at >= v_last and f.first_at < v_week))
        from (select bm.client_id, min(bm.created_at) as first_at from public.body_metrics bm
              where bm.source = 'apple_health' and private.admin_ws_counts(bm.workspace_id, p_show_test)
              group by bm.client_id) f),
      'posts', (select jsonb_build_object(
          'this_week', count(*) filter (where p.created_at >= v_week),
          'last_week', count(*) filter (where p.created_at >= v_last and p.created_at < v_week))
        from public.community_posts p
        where p.created_at >= v_last and private.admin_ws_counts(p.workspace_id, p_show_test)),
      'messages', (select jsonb_build_object(
          'this_week', count(*) filter (where msg.created_at >= v_week),
          'last_week', count(*) filter (where msg.created_at >= v_last and msg.created_at < v_week))
        from public.messages msg
        where msg.created_at >= v_last and private.admin_ws_counts(msg.workspace_id, p_show_test))),
    'health', jsonb_build_object(
      'last_push_run_at', v_push_at,
      'last_push_status', v_push_status,
      'push_failed_24h', (select count(*) from public.push_outbox o
        where o.outcome = 'failed' and o.created_at >= now() - interval '24 hours'
          and private.admin_ws_counts(o.workspace_id, p_show_test)
          -- A push with no workspace (a coach's, or a test push to someone with no coach) goes by its person.
          and (o.workspace_id is not null or private.admin_user_counts(o.user_id, p_show_test))),
      'old_builds', (select jsonb_build_object(
          'min_build', coalesce(v_min, 0),
          'people', count(*),
          'builds', coalesce(jsonb_agg(distinct b.build), '[]'::jsonb))
        from (select distinct on (d.user_id) d.user_id, d.app_build as build
              from public.push_devices d
              where d.app_build is not null
              order by d.user_id, d.updated_at desc) b
        where coalesce(v_min, 0) > 0 and b.build < v_min and private.admin_user_counts(b.user_id, p_show_test)))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_week timestamptz;
  v_coaches jsonb;
  v_clients jsonb;
  v_push_at timestamptz;
  v_push_status text;
begin
  perform private.admin_require_cap('overview.read');
  v_week := private.admin_week_start();

  select jsonb_build_object(
      'total', count(*),
      'active7', count(*) filter (where c.last_active >= now() - interval '7 days'),
      'new7', count(*) filter (where c.joined >= now() - interval '7 days'))
    into v_coaches
  from (
    select m.user_id, min(m.created_at) as joined, private.admin_coach_last_active(m.user_id, null) as last_active
    from public.workspace_members m where m.role in ('owner', 'staff') group by m.user_id
  ) c;

  select jsonb_build_object(
      'total', count(*),
      'active7', count(*) filter (where
        exists (select 1 from public.workout_logs l where l.client_id = c.user_id and l.started_at >= now() - interval '7 days')
        or exists (select 1 from public.meals ml where ml.client_id = c.user_id and ml.created_at >= now() - interval '7 days')),
      'new7', count(*) filter (where c.joined >= now() - interval '7 days'))
    into v_clients
  from (
    select m.user_id, min(m.created_at) as joined
    from public.workspace_members m where m.role = 'client' group by m.user_id
  ) c;

  select d.start_time, d.status into v_push_at, v_push_status
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
  where j.jobname = 'push-send'
  order by d.start_time desc
  limit 1;

  return jsonb_build_object(
    'coaches', v_coaches,
    'clients', v_clients,
    'workouts', (select jsonb_build_object(
        'this_week', count(*) filter (where l.finished_at >= v_week),
        'last_week', count(*) filter (where l.finished_at >= v_week - interval '7 days' and l.finished_at < v_week))
      from public.workout_logs l
      where l.status = 'completed' and l.finished_at >= v_week - interval '7 days'),
    'meals', (select jsonb_build_object(
        'this_week', count(*) filter (where ml.eaten_at >= v_week),
        'last_week', count(*) filter (where ml.eaten_at >= v_week - interval '7 days' and ml.eaten_at < v_week))
      from public.meals ml
      where ml.eaten_at >= v_week - interval '7 days'),
    'system', jsonb_build_object(
      'last_push_run_at', v_push_at,
      'last_push_status', v_push_status,
      'push_failed_24h', (select count(*) from public.push_outbox o
        where o.outcome = 'failed' and o.created_at >= now() - interval '24 hours'),
      'invites_sent_today', (select count(*) from public.client_invites i
        where i.sent_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
      'app_versions', coalesce((
        select jsonb_agg(jsonb_build_object('version', x.version, 'devices', x.devices) order by x.devices desc, x.version)
        from (select coalesce(d.app_version, 'unknown') as version, count(*) as devices
              from public.push_devices d group by 1) x), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_needs_attention()
 RETURNS TABLE(kind text, user_id uuid, name text, since timestamp with time zone, action text, invite_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('overview.read');
  return query
  with clients as (
    select m.user_id, min(m.created_at) as joined
    from public.workspace_members m where m.role = 'client' group by m.user_id
  ), coaches as (
    select m.user_id, min(m.created_at) as joined, private.admin_coach_last_active(m.user_id, null) as last_active
    from public.workspace_members m where m.role in ('owner', 'staff') group by m.user_id
  ), items as (
    select 'invite_expired'::text as kind,
      (select u.id from auth.users u where lower(u.email) = lower(i.email::text)) as user_id,
      i.full_name as name, i.expires_at as since, 'resend_invite'::text as action, i.id as invite_id
    from public.client_invites i
    where i.accepted_at is null and i.expires_at < now()
    union all
    select 'no_signin_7d', c.user_id, private.admin_name(c.user_id), coalesce(u.last_sign_in_at, c.joined), 'open', null
    from clients c join auth.users u on u.id = c.user_id
    where coalesce(u.last_sign_in_at, c.joined) < now() - interval '7 days'
    union all
    select 'notifications_off', c.user_id, private.admin_name(c.user_id), c.joined, 'open', null
    from clients c
    where not private.admin_notifications_on(c.user_id)
    union all
    select 'push_failed', o.user_id, private.admin_name(o.user_id), min(o.created_at), 'open', null
    from public.push_outbox o
    where o.outcome = 'failed' and o.created_at >= now() - interval '24 hours'
    group by o.user_id
    union all
    select 'coach_inactive_14d', c.user_id, private.admin_name(c.user_id), coalesce(c.last_active, c.joined), 'open', null
    from coaches c
    where coalesce(c.last_active, c.joined) < now() - interval '14 days'
    union all
    select 'coach_no_meals', m.user_id, private.admin_name(m.user_id), m.created_at, 'open', null
    from public.workspace_members m
    where m.role = 'owner'
      and not exists (select 1 from public.coach_meals cm where cm.workspace_id = m.workspace_id and cm.deleted_at is null)
  )
  select r.kind, r.user_id, r.name, r.since, r.action, r.invite_id from items r
  order by r.since, r.kind, r.user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_health_latest()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('health.read');
  return private.health_latest();
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_coaches()
 RETURNS TABLE(user_id uuid, name text, workspace_id uuid, workspace_name text, created_at timestamp with time zone, clients integer, last_active timestamp with time zone, workouts_built_week integer, programs_assigned_week integer, health text, role member_role, is_test boolean, workouts_assigned_week integer, clients_assigned_week integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_week timestamptz;
begin
  perform private.admin_require_cap('people.read');
  v_week := private.admin_week_start();
  return query
  select x.user_id, x.name, x.workspace_id, x.workspace_name, x.created_at, x.clients, x.last_active,
    x.workouts_built_week, x.programs_assigned_week, private.admin_coach_health(x.last_active), x.role, x.is_test,
    x.workouts_assigned_week, x.clients_assigned_week
  from (
    select m.user_id, private.admin_name(m.user_id) as name, m.workspace_id, w.name as workspace_name, m.created_at,
      (select count(*)::integer from public.workspace_members c
       where c.workspace_id = m.workspace_id and c.role = 'client') as clients,
      private.admin_coach_last_active(m.user_id, m.workspace_id) as last_active,
      (select count(*)::integer from public.workouts wo
       where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is null
         and wo.created_at >= v_week) as workouts_built_week,
      (select count(*)::integer from public.program_assignments pa
       where pa.workspace_id = m.workspace_id and pa.created_by = m.user_id
         and pa.created_at >= v_week) as programs_assigned_week,
      (select count(*)::integer from public.workouts wo
       where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is not null
         and wo.assignment_id is null and wo.created_at >= v_week) as workouts_assigned_week,
      (select count(distinct a.client_id)::integer from (
         select wo.client_id from public.workouts wo
         where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is not null
           and wo.assignment_id is null and wo.created_at >= v_week
         union all
         select pa.client_id from public.program_assignments pa
         where pa.workspace_id = m.workspace_id and pa.created_by = m.user_id and pa.created_at >= v_week) a
      ) as clients_assigned_week,
      m.role, w.is_test
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    where m.role in ('owner', 'staff')
  ) x
  order by x.name, x.workspace_name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_coach(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ws uuid[];
begin
  perform private.admin_require_cap('people.read');
  select array_agg(m.workspace_id) into v_ws
  from public.workspace_members m where m.user_id = p_user_id and m.role in ('owner', 'staff');
  if v_ws is null then
    raise exception 'admin: not a coach' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'user_id', p_user_id,
    'name', private.admin_name(p_user_id),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', c.name) order by c.name, c.user_id)
      from (select distinct m.user_id, private.admin_name(m.user_id) as name
            from public.workspace_members m where m.workspace_id = any (v_ws) and m.role = 'client') c), '[]'::jsonb),
    'programs', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'weeks', p.weeks) order by p.name, p.id)
      from public.programs p where p.workspace_id = any (v_ws)), '[]'::jsonb),
    'meals_shared', (select count(*) from public.coach_meals cm where cm.workspace_id = any (v_ws) and cm.deleted_at is null),
    'median_reply_minutes_30d', (
      with msgs as (
        select m.conversation_id, m.created_at, m.sender_id = c.client_id as from_client,
          lag(m.sender_id = c.client_id) over (partition by m.conversation_id order by m.created_at, m.id) as prev_from_client
        from public.messages m join public.conversations c on c.id = m.conversation_id
        where c.workspace_id = any (v_ws) and m.created_at >= now() - interval '30 days'
      ), gaps as (
        select extract(epoch from (
          select min(r.created_at) from public.messages r
          where r.conversation_id = s.conversation_id and r.sender_id = p_user_id and r.created_at > s.created_at
        ) - s.created_at) / 60 as minutes
        from msgs s
        where s.from_client and s.prev_from_client is distinct from true
      )
      select round(percentile_cont(0.5) within group (order by g.minutes))::integer from gaps g where g.minutes is not null
    ),
    'two_step', jsonb_build_object(
      'passkeys', coalesce((
        select jsonb_agg(p.friendly_name order by p.created_at, p.passkey_id)
        from public.coach_passkeys p where p.user_id = p_user_id), '[]'::jsonb),
      'authenticator', exists (
        select 1 from auth.mfa_factors f
        where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified'),
      'recovery_codes_left', (
        select count(*) from public.coach_recovery_codes r where r.user_id = p_user_id and r.used_at is null),
      'set_up', (select s.codes_generated_at is not null from public.coach_security s where s.user_id = p_user_id),
      'last_signin_at', (select s.last_signin_at from public.coach_security s where s.user_id = p_user_id),
      'last_signin_method', (select s.last_signin_method from public.coach_security s where s.user_id = p_user_id)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_client(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.admin_role;
  v_user auth.users%rowtype;
  v_member public.workspace_members%rowtype;
begin
  v_role := private.admin_require_cap('people.read');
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_people()
 RETURNS TABLE(user_id uuid, kind text, name text, email text, coach_name text, coach_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.admin_role;
begin
  v_role := private.admin_require_cap('people.read');
  return query
  with people as (
    select distinct on (m.user_id) m.user_id, 'coach'::text as kind, null::uuid as coach_id
    from public.workspace_members m where m.role in ('owner', 'staff')
    order by m.user_id
  ), clients as (
    select distinct on (m.user_id) m.user_id, 'client'::text as kind,
      (select o.user_id from public.workspace_members o
       where o.workspace_id = m.workspace_id and o.role = 'owner' limit 1) as coach_id
    from public.workspace_members m where m.role = 'client'
    order by m.user_id, m.created_at desc
  ), removed as (
    select r.user_id, 'client'::text as kind, null::uuid as coach_id
    from (select pc.user_id from public.past_clients pc
          union
          select c.user_id from public.closed_workspace_clients c) r
    where not exists (select 1 from public.workspace_members m where m.user_id = r.user_id and m.role = 'client')
  ), known as (
    select * from people union all select * from clients union all select * from removed
  ), accounts as (
    select u.id as user_id, 'account'::text as kind, null::uuid as coach_id
    from auth.users u
    where not exists (select 1 from known k where k.user_id = u.id)
  ), everyone as (
    select * from known union all select * from accounts
  )
  select e.user_id, e.kind, private.admin_name(e.user_id), private.admin_email_for(v_role, u.email::text),
    case when e.coach_id is null then null else private.admin_name(e.coach_id) end, e.coach_id
  from everyone e join auth.users u on u.id = e.user_id
  order by 3, e.kind;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_invite_log(p_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(id uuid, email text, workspace_id uuid, workspace_name text, first_name text, last_name text, created_at timestamp with time zone, expires_at timestamp with time zone, accepted_at timestamp with time zone, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.admin_role;
  v_email text;
begin
  v_role := private.admin_require_cap('logs.read');
  if p_user_id is not null then
    select lower(u.email) into v_email from auth.users u where u.id = p_user_id;
  end if;
  return query
  select i.id, private.admin_email_for(v_role, i.email::text), i.workspace_id, w.name, i.first_name, i.last_name,
    i.created_at, i.expires_at, i.accepted_at,
    case when i.accepted_at is not null then 'accepted' when i.expires_at < now() then 'expired' else 'pending' end
  from public.client_invites i
  join public.workspaces w on w.id = i.workspace_id
  where p_user_id is null or i.accepted_by = p_user_id or lower(i.email::text) = v_email
  order by i.created_at desc, i.id
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_push_log(p_user_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(id uuid, at timestamp with time zone, user_id uuid, name text, type text, outcome text, attempts integer, last_error text, sent_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('logs.read');
  return query
  select o.id, o.created_at, o.user_id, private.admin_name(o.user_id), o.type, o.outcome, o.attempts, o.last_error, o.sent_at
  from public.push_outbox o
  where p_user_id is null or o.user_id = p_user_id
  order by o.created_at desc, o.id
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_coaches()
 RETURNS TABLE(workspace_id uuid, is_test boolean, has_billing boolean, status billing_status, tier_code billing_tier, "interval" billing_interval, market billing_market, market_flag text, client_limit integer, client_limit_override integer, active_clients integer, paused_clients integer, open_invites integer, seats_in_use integer, trial_ends_at timestamp with time zone, current_period_end timestamp with time zone, cancel_at_period_end boolean, comp_reason text, comp_until timestamp with time zone, pending_tier_code billing_tier)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('billing.status');
  return query
  select w.id, w.is_test, b.workspace_id is not null, b.status, b.tier_code, b.interval, b.market, b.market_flag,
    private.client_limit(w.id), b.client_limit_override,
    (select count(*)::integer from public.workspace_members m
     where m.workspace_id = w.id and m.role = 'client'
       and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id)),
    (select count(*)::integer from public.paused_clients p
     join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id and m.role = 'client'
     where p.workspace_id = w.id),
    (select count(*)::integer from public.client_invites i
     where i.workspace_id = w.id and i.accepted_at is null and i.expires_at > now()),
    private.seats_in_use(w.id),
    b.trial_ends_at, b.current_period_end, coalesce(b.cancel_at_period_end, false), b.comp_reason, b.comp_until,
    b.pending_tier_code
  from public.workspaces w
  left join public.workspace_billing b on b.workspace_id = w.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_paused(p_ws uuid)
 RETURNS TABLE(user_id uuid, name text, paused_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('billing.status');
  return query
  select p.user_id, private.admin_name(p.user_id), p.paused_at
  from public.paused_clients p
  where p.workspace_id = p_ws
  order by p.paused_at desc, p.user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_payments(p_ws uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 200)
 RETURNS TABLE(id uuid, paid_at timestamp with time zone, created_at timestamp with time zone, workspace_id uuid, workspace_name text, is_test boolean, amount_minor bigint, currency text, fee_minor bigint, tax_minor bigint, method text, status text, initiated_by text, razorpay_payment_id text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('billing.money');
  return query
  select p.id, p.paid_at, p.created_at, p.workspace_id, coalesce(w.name, p.workspace_name), coalesce(w.is_test, false),
    p.amount_minor, p.currency, p.fee_minor, p.tax_minor, p.method, p.status, p.initiated_by, p.razorpay_payment_id
  from public.billing_payments p
  left join public.workspaces w on w.id = p.workspace_id
  where p_ws is null or p.workspace_id = p_ws
  order by coalesce(p.paid_at, p.created_at) desc, p.id
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_events(p_ws uuid DEFAULT NULL::uuid, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 200, p_show_test boolean DEFAULT false)
 RETURNS TABLE(id uuid, received_at timestamp with time zone, event_type text, workspace_id uuid, workspace_name text, processed_at timestamp with time zone, error text, attempts integer, next_retry_at timestamp with time zone, razorpay_event_id text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('billing.money');
  return query select * from private.admin_billing_event_rows(p_ws, p_type,
    least(greatest(coalesce(p_limit, 200), 1), 1000), coalesce(p_show_test, false));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_events_export(p_ws uuid DEFAULT NULL::uuid, p_type text DEFAULT NULL::text, p_show_test boolean DEFAULT false)
 RETURNS TABLE(id uuid, received_at timestamp with time zone, event_type text, workspace_id uuid, workspace_name text, processed_at timestamp with time zone, error text, attempts integer, next_retry_at timestamp with time zone, razorpay_event_id text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rows integer;
begin
  perform private.admin_require_cap('billing.money');
  return query select * from private.admin_billing_event_rows(p_ws, p_type, 10000, coalesce(p_show_test, false));
  get diagnostics v_rows = row_count;
  perform private.admin_audit('export_billing_log', null,
    jsonb_build_object('workspace_id', p_ws, 'event_type', p_type, 'show_test', coalesce(p_show_test, false), 'rows', v_rows));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_billing_event_types()
 RETURNS SETOF text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('billing.money');
  return query select distinct e.event_type from public.billing_events e order by 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_audit(p_limit integer DEFAULT 200)
 RETURNS TABLE(id bigint, at timestamp with time zone, admin_id uuid, admin_name text, action text, target_user_id uuid, target_name text, details jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.admin_role;
begin
  v_role := private.admin_require_cap('audit.read');
  return query
  select a.id, a.at, a.admin_id, private.admin_name(a.admin_id), a.action, a.target_user_id,
    case when a.target_user_id is null then null else private.admin_name(a.target_user_id) end, a.details
  from public.admin_audit_log a
  where (select private.admin_role_has(v_role, 'audit.read_all')) or a.admin_id = auth.uid()
  order by a.id desc
  limit least(greatest(coalesce(p_limit, 200), 0), 1000);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_can_invite(p_workspace_id uuid, p_emails text[] DEFAULT '{}'::text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_emails text[];
  v_target uuid;
  v_moved boolean := false;
begin
  perform private.admin_require_cap('invites.manage');
  if not exists (select 1 from public.workspaces w where w.id = p_workspace_id) then
    return false;
  end if;
  select coalesce(array_agg(distinct lower(btrim(e))), '{}') into v_emails
  from unnest(coalesce(p_emails, '{}')) e where btrim(e) <> '';
  if cardinality(v_emails) = 0
    or exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = any (v_emails))
    or exists (
      select 1 from unnest(v_emails) e
      where not exists (select 1 from public.client_invites i where lower(i.email::text) = e)
        and not exists (select 1 from public.past_clients pc where lower(pc.email) = e)
        and not exists (select 1 from public.closed_workspace_clients c join auth.users u on u.id = c.user_id
                        where lower(u.email) = e)
    )
  then
    return false;
  end if;
  if cardinality(v_emails) = 1 then
    select u.id into v_target from auth.users u where lower(u.email) = v_emails[1];
  end if;
  if v_target is not null then
    with used as (
      delete from private.admin_pending_moves pm
      where pm.admin_id = auth.uid() and pm.user_id = v_target and pm.workspace_id = p_workspace_id
        and pm.created_at >= now() - interval '10 minutes'
      returning 1)
    select exists (select 1 from used) into v_moved;
  end if;
  if not v_moved then
    perform private.admin_audit('resend_invite', v_target,
      jsonb_build_object('workspace_id', p_workspace_id, 'emails', to_jsonb(v_emails)));
  end if;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_cancel_invite(p_invite_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_invite public.client_invites%rowtype;
begin
  perform private.admin_require_cap('invites.manage');
  delete from public.client_invites i where i.id = p_invite_id and i.accepted_at is null returning * into v_invite;
  if v_invite.id is null then
    raise exception 'admin: invite is not pending' using errcode = 'P0002';
  end if;
  perform private.admin_audit('cancel_invite',
    (select u.id from auth.users u where lower(u.email) = lower(v_invite.email::text)),
    jsonb_build_object('invite_id', v_invite.id, 'workspace_id', v_invite.workspace_id, 'email', v_invite.email::text));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_log_action(p_action text, p_target uuid, p_details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('people.act');
  if p_action is null or p_action not in ('password_reset') then
    raise exception 'admin: unknown action' using errcode = '22023';
  end if;
  if p_target is not null and not exists (select 1 from auth.users u where u.id = p_target) then
    raise exception 'admin: target is not a user' using errcode = '22023';
  end if;
  if octet_length(coalesce(p_details, '{}'::jsonb)::text) > 2048 then
    raise exception 'admin: details too large' using errcode = '22023';
  end if;
  perform private.admin_audit(p_action, p_target, p_details);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_log_timeline_view(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('people.act');
  perform private.admin_audit('log_timeline_view', p_user_id, '{}'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_move_client(p_user_id uuid, p_from_workspace_id uuid, p_to_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('people.move');
  if p_from_workspace_id = p_to_workspace_id then
    raise exception 'admin: pick a different coach' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspaces w where w.id = p_to_workspace_id) then
    raise exception 'admin: no such coach' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.workspace_members m
                 where m.workspace_id = p_from_workspace_id and m.user_id = p_user_id and m.role = 'client') then
    raise exception 'admin: not a client of that coach' using errcode = 'P0002';
  end if;
  perform private.remove_client_core(p_from_workspace_id, p_user_id,
    (select o.user_id from public.workspace_members o where o.workspace_id = p_from_workspace_id and o.role = 'owner' limit 1));
  delete from private.admin_pending_moves pm where pm.created_at < now() - interval '1 hour';
  insert into private.admin_pending_moves (admin_id, user_id, workspace_id)
  values (auth.uid(), p_user_id, p_to_workspace_id)
  on conflict (admin_id, user_id, workspace_id) do update set created_at = now();
  perform private.admin_audit('move_client', p_user_id, jsonb_build_object(
    'from_workspace_id', p_from_workspace_id, 'to_workspace_id', p_to_workspace_id,
    'from_workspace_name', (select w.name from public.workspaces w where w.id = p_from_workspace_id),
    'to_workspace_name', (select w.name from public.workspaces w where w.id = p_to_workspace_id)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_remove_client(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ws uuid;
  v_done uuid[] := '{}';
begin
  perform private.admin_require_cap('people.move');
  for v_ws in
    select m.workspace_id from public.workspace_members m
    where m.user_id = p_user_id and m.role = 'client'
    order by m.created_at, m.workspace_id
  loop
    perform private.remove_client_core(v_ws, p_user_id,
      (select o.user_id from public.workspace_members o where o.workspace_id = v_ws and o.role = 'owner' limit 1));
    v_done := v_done || v_ws;
  end loop;
  if cardinality(v_done) = 0 then
    raise exception 'admin: not a client' using errcode = 'P0002';
  end if;
  perform private.admin_audit('remove_client', p_user_id, jsonb_build_object('workspace_ids', to_jsonb(v_done)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_send_test_push(p_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  perform private.admin_require_cap('people.act');
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'admin: no such user' using errcode = 'P0002';
  end if;
  -- Serialise concurrent calls for this user so both can't pass the check.
  perform pg_advisory_xact_lock(hashtextextended('admin_send_test_push:' || p_user_id::text, 0));
  if exists (
    select 1 from public.push_outbox o
    where o.user_id = p_user_id and o.type = 'test' and o.created_at > now() - interval '60 seconds'
  ) then
    raise exception 'admin: test notification already sent, wait a minute';
  end if;
  v_id := gen_random_uuid();
  insert into public.push_outbox (id, user_id, workspace_id, type, group_key)
  values (v_id, p_user_id,
    (select m.workspace_id from public.workspace_members m where m.user_id = p_user_id and m.role = 'client'
     order by m.created_at desc limit 1),
    'test', 'test:' || v_id::text);
  perform private.admin_audit('send_test_push', p_user_id, jsonb_build_object('push_id', v_id));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_view_as_snapshot(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ws uuid;
  v_today date;
  v_monday date;
begin
  perform private.admin_require_cap('people.view_as');
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'admin: no such user' using errcode = 'P0002';
  end if;
  select m.workspace_id into v_ws from public.workspace_members m
  where m.user_id = p_user_id and m.role = 'client'
  order by m.created_at desc limit 1;
  v_today := public.client_today(p_user_id, v_ws);
  v_monday := date_trunc('week', v_today)::date;

  perform private.admin_audit('view_as_snapshot', p_user_id, jsonb_build_object('workspace_id', v_ws));

  return jsonb_build_object(
    'profile', (select jsonb_build_object('name', coalesce(btrim(p.full_name), ''), 'units', p.units)
                from public.profiles p where p.id = p_user_id),
    'coach', (select jsonb_build_object('name', private.admin_name(o.user_id))
              from public.workspace_members o where o.workspace_id = v_ws and o.role = 'owner' limit 1),
    'today', jsonb_build_object('date', v_today, 'workouts', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'status',
          case
            when exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed') then 'done'
            when exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'in_progress')
              then 'in_progress'
            else 'planned' end) order by w.created_at, w.id)
      from public.workouts w
      where w.workspace_id = v_ws and w.client_id = p_user_id and w.scheduled_on = v_today), '[]'::jsonb)),
    'week', (select jsonb_build_object(
        'done', count(*) filter (where exists (
          select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')),
        'planned', count(*))
      from public.workouts w
      where w.workspace_id = v_ws and w.client_id = p_user_id and w.scheduled_on between v_monday and v_monday + 6),
    'recent_logs', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.name, 'finished_at', x.finished_at,
          'duration_s', x.duration_s, 'volume', x.volume) order by x.finished_at desc, x.id)
      from (
        select l.id, l.name, l.finished_at,
          extract(epoch from (l.finished_at - l.started_at))::integer as duration_s,
          (select (a.result ->> 'volumeKg')::numeric from public.awards a where a.log_id = l.id) as volume
        from public.workout_logs l
        where l.workspace_id = v_ws and l.client_id = p_user_id and l.status = 'completed'
        order by l.finished_at desc, l.id
        limit 10) x), '[]'::jsonb),
    'meals_today', coalesce((
      select jsonb_agg(jsonb_build_object('name', ml.name, 'kcal', ml.calories, 'protein_g', ml.protein_g)
        order by ml.eaten_at, ml.id)
      from public.meals ml
      where ml.workspace_id = v_ws and ml.client_id = p_user_id and ml.eaten_on = v_today), '[]'::jsonb),
    'targets', (select jsonb_build_object('kcal', t.calories, 'protein_g', t.protein_g)
                from public.nutrition_targets t where t.workspace_id = v_ws and t.client_id = p_user_id),
    'goal', (select jsonb_build_object('text', g.goal, 'target_date', g.target_date)
             from public.client_goals g where g.workspace_id = v_ws and g.client_id = p_user_id),
    'coach_meals', (select count(*) from public.coach_meals cm where cm.workspace_id = v_ws and cm.deleted_at is null),
    'bests', coalesce((
      select jsonb_agg(jsonb_build_object('exercise', x.exercise, 'weight', x.weight, 'reps', x.reps, 'at', x.at)
        order by x.at desc)
      from (
        select e.name as exercise, pr.value_kg as weight, pr.reps, pr.achieved_at as at
        from public.personal_records pr join public.exercises e on e.id = pr.exercise_id
        where pr.workspace_id = v_ws and pr.client_id = p_user_id and pr.kind = 'heaviest'
        order by pr.achieved_at desc, pr.id
        limit 5) x), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_run_health_check()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('health.run');
  -- The lock makes a second click at the same moment skip the run (it just reads the latest).
  if pg_try_advisory_xact_lock(hashtext('health_run'))
    and not exists (select 1 from public.health_checks where run_at >= clock_timestamp() - interval '1 minute') then
    perform private.health_run(true);
  end if;
  return private.health_latest();
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_admins()
 RETURNS TABLE(user_id uuid, email text, first_name text, last_name text, role admin_role, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('admins.manage');
  return query
    select a.user_id, u.email::text, coalesce(p.first_name, ''), coalesce(p.last_name, ''), a.role, a.created_at
    from public.admin_users a
    join auth.users u on u.id = a.user_id
    left join public.profiles p on p.id = a.user_id
    order by a.role desc, u.email;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_admin(p_email text, p_role admin_role)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_email text;
  v_previous public.admin_role;
  v_factors integer;
begin
  perform private.admin_require_cap('admins.manage');
  perform private.admin_require_fresh();
  if p_role is null then
    raise exception 'admin: role is required' using errcode = '22023';
  end if;

  select u.id, u.email into v_user, v_email from auth.users u
  where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_user is null then
    raise exception 'admin: no account with that email' using errcode = 'P0002';
  end if;

  -- Without an authenticator, whoever signs in first with the password would set up their own and become this admin.
  select count(*) into v_factors from auth.mfa_factors f
  where f.user_id = v_user and f.factor_type = 'totp' and f.status = 'verified';
  if v_factors = 0 then
    raise exception 'admin: ask them to set up two-step first' using errcode = 'P0001';
  elsif v_factors > 1 then
    raise exception 'admin: that account has more than one authenticator; remove the extra one first' using errcode = 'P0001';
  end if;

  select a.role into v_previous from public.admin_users a where a.user_id = v_user for update;
  insert into public.admin_users (user_id, role, created_by)
  values (v_user, p_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  if v_previous = 'owner' and p_role <> 'owner' then
    perform private.admin_keep_an_owner();
  end if;

  perform private.admin_audit('set_admin', v_user,
    jsonb_build_object('email', v_email, 'role', p_role, 'previous_role', v_previous));
  return v_user;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_remove_admin(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.admin_role;
begin
  perform private.admin_require_cap('admins.manage');
  perform private.admin_require_fresh();
  delete from public.admin_users a where a.user_id = p_user_id returning a.role into v_role;
  if v_role is null then
    raise exception 'admin: not an admin' using errcode = 'P0002';
  end if;
  if v_role = 'owner' then
    perform private.admin_keep_an_owner();
  end if;
  perform private.admin_audit('remove_admin', p_user_id, jsonb_build_object('role', v_role));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_coach_delete_preview(p_workspace_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text;
  v_owner uuid;
begin
  perform private.admin_require_cap('coaches.manage');
  select w.name into v_name from public.workspaces w where w.id = p_workspace_id;
  if v_name is null then
    raise exception 'admin: no such workspace' using errcode = 'P0002';
  end if;
  select m.user_id into v_owner from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.role = 'owner' order by m.created_at limit 1;
  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'workspace_name', v_name,
    'coach_id', v_owner,
    'coach_name', private.admin_name(v_owner),
    'counts', private.admin_workspace_counts(p_workspace_id),
    'delete_account_ids', to_jsonb(private.admin_workspace_accounts_to_delete(p_workspace_id)),
    'blocker', private.admin_delete_coach_blocker(auth.uid(), p_workspace_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_require_owner()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('coaches.manage');
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_require_owner_fresh()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.admin_require_cap('coaches.manage');
  perform private.admin_require_fresh();
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_coach_email_status(p_admin_id uuid, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
begin
  perform private.admin_require_cap_for(p_admin_id, 'coaches.manage');
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then
    return 'new';
  elsif exists (select 1 from public.workspace_members m where m.user_id = v_user and m.role in ('owner', 'staff')) then
    return 'coach';
  elsif exists (select 1 from public.admin_users a where a.user_id = v_user) then
    return 'admin';
  end if;
  return 'client';
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_coach(p_admin_id uuid, p_user_id uuid, p_workspace_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text := btrim(coalesce(p_workspace_name, ''));
  v_email text;
  v_ws uuid;
begin
  perform private.admin_require_cap_for(p_admin_id, 'coaches.manage');
  if v_name = '' or char_length(v_name) > 80 then
    raise exception 'admin: workspace name must be 1 to 80 characters' using errcode = '22023';
  end if;
  select u.email::text into v_email from auth.users u where u.id = p_user_id;
  if v_email is null then
    raise exception 'admin: no such account' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.workspace_members m where m.user_id = p_user_id) then
    raise exception 'admin: that account already belongs to a workspace' using errcode = '23505';
  end if;
  if exists (select 1 from public.admin_users a where a.user_id = p_user_id) then
    raise exception 'admin: that email belongs to a CalTracker admin' using errcode = '23505';
  end if;

  insert into public.workspaces (name) values (v_name) returning id into v_ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, p_user_id, 'owner');
  perform private.admin_audit_as(p_admin_id, 'add_coach', p_user_id,
    jsonb_build_object('workspace_id', v_ws, 'workspace_name', v_name, 'email', v_email));
  return v_ws;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_coach(p_admin_id uuid, p_workspace_id uuid, p_confirm_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text;
  v_owner uuid;
  v_blocker text;
  v_counts jsonb;
  v_accounts uuid[];
  v_clients jsonb;
begin
  perform private.admin_require_cap_for(p_admin_id, 'coaches.manage');
  select w.name into v_name from public.workspaces w where w.id = p_workspace_id for update;
  if v_name is null then
    raise exception 'admin: no such workspace' using errcode = 'P0002';
  end if;
  if p_confirm_name is distinct from v_name then
    raise exception 'admin: type the workspace name exactly to confirm' using errcode = '22023';
  end if;
  v_blocker := private.admin_delete_coach_blocker(p_admin_id, p_workspace_id);
  if v_blocker <> '' then
    raise exception 'admin: %', v_blocker using errcode = '55000';
  end if;
  -- No one joins or leaves while this runs.
  perform 1 from public.workspace_members m where m.workspace_id = p_workspace_id for update;

  select m.user_id into v_owner from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.role = 'owner' order by m.created_at limit 1;
  v_counts := private.admin_workspace_counts(p_workspace_id);
  v_accounts := private.admin_workspace_accounts_to_delete(p_workspace_id);

  insert into public.closed_workspace_clients (user_id, first_name, last_name, workspace_name, joined_at)
  select m.user_id, coalesce(p.first_name, ''), coalesce(p.last_name, ''), v_name, m.created_at
  from public.workspace_members m
  left join public.profiles p on p.id = m.user_id
  where m.workspace_id = p_workspace_id and m.role = 'client'
  on conflict (user_id) do update
    set first_name = excluded.first_name, last_name = excluded.last_name,
        workspace_name = excluded.workspace_name, joined_at = excluded.joined_at, closed_at = now();

  select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'email', lower(btrim(u.email)),
           'first_name', c.first_name) order by lower(btrim(u.email))), '[]'::jsonb)
  into v_clients
  from public.closed_workspace_clients c
  join auth.users u on u.id = c.user_id
  join public.workspace_members m on m.user_id = c.user_id and m.workspace_id = p_workspace_id and m.role = 'client';

  perform private.admin_audit_as(p_admin_id, 'delete_coach', v_owner, jsonb_build_object(
    'workspace_id', p_workspace_id,
    'workspace_name', v_name,
    'coach_name', private.admin_name(v_owner),
    'counts', v_counts,
    'deleted_account_ids', to_jsonb(v_accounts),
    'client_ids', coalesce((select jsonb_agg(x -> 'user_id') from jsonb_array_elements(v_clients) x), '[]'::jsonb)));

  -- A system write: no Live Sync tombstones or "customised" marks for rows that are about to go.
  perform set_config('caltracker.system_write', 'on', true);
  delete from public.workspaces w where w.id = p_workspace_id;
  perform set_config('caltracker.system_write', '', true);

  return jsonb_build_object(
    'workspace_name', v_name,
    'coach_name', private.admin_name(v_owner),
    'delete_account_ids', to_jsonb(v_accounts),
    'clients', v_clients);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reset_two_step(p_admin_id uuid, p_user_id uuid, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_codes integer;
  v_passkeys integer;
  v_devices integer;
  v_sessions integer := 0;
  v_sessions_ended boolean := true;
begin
  perform private.admin_require_cap_for(p_admin_id, 'two_step.reset');
  if not exists (select 1 from public.workspace_members m where m.user_id = p_user_id and m.role in ('owner', 'staff')) then
    raise exception 'admin: not a coach' using errcode = 'P0002';
  end if;
  if p_admin_id = p_user_id then
    raise exception 'admin: you can''t reset your own two-step sign-in here' using errcode = '22023';
  end if;

  delete from public.coach_recovery_codes c where c.user_id = p_user_id and c.used_at is null;
  get diagnostics v_codes = row_count;
  delete from public.coach_recovery_codes c where c.user_id = p_user_id;
  delete from public.coach_passkeys p where p.user_id = p_user_id;
  get diagnostics v_passkeys = row_count;
  delete from public.coach_trusted_devices d where d.user_id = p_user_id and d.expires_at > now();
  get diagnostics v_devices = row_count;
  delete from public.coach_trusted_devices d where d.user_id = p_user_id;

  insert into public.coach_security as s (user_id, device_epoch, epoch_at, codes_generated_at)
  values (p_user_id, 1, now(), null)
  on conflict (user_id) do update
    set device_epoch = s.device_epoch + 1, epoch_at = now(), epoch_keep_session = null, codes_generated_at = null,
      totp_factor_id = null, failed_attempts = 0, locked_until = null, updated_at = now();
  insert into public.coach_security_events (user_id, kind, details) values (p_user_id, 'admin_reset', jsonb_build_object('admin_id', p_admin_id));

  -- End every Supabase session of the coach (their refresh tokens go with them), so no app or browser stays signed in.
  -- If this database doesn't let us (hosted grants on auth.sessions), the epoch bump above still locks every session
  -- out of the coach site, and the reset goes on; the audit row says which.
  begin
    delete from auth.sessions x where x.user_id = p_user_id;
    get diagnostics v_sessions = row_count;
  exception when insufficient_privilege then
    v_sessions_ended := false;
  end;

  perform private.admin_audit_as(p_admin_id, 'reset_two_step', p_user_id,
    coalesce(p_details, '{}'::jsonb) || jsonb_build_object(
      'recovery_codes_left', v_codes, 'approved_passkeys', v_passkeys, 'trusted_devices', v_devices,
      'sessions_ended', v_sessions, 'sessions_end_failed', not v_sessions_ended));
  return jsonb_build_object('recovery_codes_left', v_codes, 'approved_passkeys', v_passkeys, 'trusted_devices', v_devices,
    'sessions_ended', v_sessions, 'sessions_end_failed', not v_sessions_ended);
end;
$function$;
