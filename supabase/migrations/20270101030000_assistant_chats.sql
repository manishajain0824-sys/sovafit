-- Saved Sova chats: the coach's own words, Sova's text answers and what happened to each card (confirmed, cancelled,
-- failed). Never what a tool returned. Plan: coach-chatbot 3.13; drawing history-v2 (product owner, 1 Jan 2027).
--
-- Who can read a chat: only the coach who had it, in that workspace, from a secure (two-step) session. Not the workspace
-- owner for a staff coach's chats or the other way round, not clients, not the admin site (which only counts them).
-- Written only through assistant_save_chat, with the coach's own token.
--
-- What deletes a chat:
--   * the coach, one or all, at once;
--   * a client leaving the workspace or deleting their account: every chat linked to them, and every chat of that
--     workspace with their full name in it;
--   * the coach leaving the workspace (membership) or deleting their account (foreign keys);
--   * app_config.assistant_chat_days after its last message (90), by a nightly pg_cron job;
--   * a 31st chat: the oldest goes, and the coach is told (assistant_chat_notices, numbers only).
--
-- Size (Free plan, 500 MB database): at most 30 chats of 200 messages of 4 KB a coach, about 24 MB; 1-2 MB in real use.
-- The daily health check measures the tables and warns when the database passes 300 MB; the answer is then a setting, not
-- a migration: update public.app_config set assistant_chat_days = 30;
set lock_timeout = '5s';

-- 1. Tables ------------------------------------------------------------------------------------------------------------

alter table public.app_config add column assistant_chat_days integer not null default 90
  check (assistant_chat_days between 1 and 90);
comment on column public.app_config.assistant_chat_days is
  'Days a coach''s saved Sova chat is kept after its last message. The privacy policy says 90 days after the last message.';

create table public.assistant_threads (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (octet_length(title) between 1 and 400),
  -- The last card's outcome for the list, e.g. "Message to Sam confirmed". Empty when there was none.
  note text not null default '' check (octet_length(note) <= 400),
  -- The chat read words written by clients: the warning stays when it is opened again.
  tainted boolean not null default false,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index assistant_threads_user_idx on public.assistant_threads (user_id, last_at desc);
create index assistant_threads_workspace_idx on public.assistant_threads (workspace_id);
create index assistant_threads_last_idx on public.assistant_threads (last_at);

create table public.assistant_messages (
  thread_id uuid not null references public.assistant_threads on delete cascade,
  id uuid not null,
  seq bigint generated always as identity,
  role text not null check (role in ('coach', 'tap', 'sova', 'card')),
  text text not null default '' check (octet_length(text) <= 4096),
  -- Display only: what the card was and how it ended. Nothing in it can be run again.
  card jsonb,
  created_at timestamptz not null default now(),
  primary key (thread_id, id),
  check ((role = 'card') = (card is not null)),
  check (card is null or (
    jsonb_typeof(card) = 'object'
    and card - array['kind', 'title', 'body', 'outcome', 'at'] = '{}'::jsonb
    and coalesce(card ->> 'kind', '') in ('message', 'workout', 'meal', 'settings', 'notes')
    and coalesce(card ->> 'outcome', '') in ('open', 'confirmed', 'cancelled', 'failed', 'unknown')
    and coalesce(jsonb_typeof(card -> 'title'), '') = 'string'
    and octet_length(card::text) <= 4096))
);

-- Which clients a chat touched: everyone a tool returned, and everyone on a card.
create table public.assistant_thread_clients (
  thread_id uuid not null references public.assistant_threads on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  primary key (thread_id, client_id)
);
create index assistant_thread_clients_client_idx on public.assistant_thread_clients (client_id);

-- What the list tells the coach once. Numbers only.
create table public.assistant_chat_notices (
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  dropped integer not null default 0,
  client_removed integer not null default 0,
  primary key (workspace_id, user_id)
);
create index assistant_chat_notices_user_idx on public.assistant_chat_notices (user_id);

revoke all on table public.assistant_threads, public.assistant_messages, public.assistant_thread_clients, public.assistant_chat_notices
  from public, anon, authenticated, service_role;
grant select, delete on public.assistant_threads to authenticated;
grant select on public.assistant_messages, public.assistant_thread_clients to authenticated;
alter table public.assistant_threads enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.assistant_thread_clients enable row level security;
alter table public.assistant_chat_notices enable row level security;

-- my_coach_workspaces() is empty without a secure session, and holds only the workspaces the caller coaches now.
create policy assistant_threads_read on public.assistant_threads for select to authenticated using (
  user_id = (select auth.uid())
  and workspace_id = any ((select public.my_coach_workspaces())::uuid[])
  and last_at > now() - make_interval(days => coalesce((select c.assistant_chat_days from public.app_config c limit 1), 90))
);
create policy assistant_threads_delete on public.assistant_threads for delete to authenticated using (
  user_id = (select auth.uid())
  and workspace_id = any ((select public.my_coach_workspaces())::uuid[])
);
create policy coach_two_step on public.assistant_threads as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
-- The threads policies apply inside these.
create policy assistant_messages_read on public.assistant_messages for select to authenticated using (
  exists (select 1 from public.assistant_threads t where t.id = thread_id)
);
create policy assistant_thread_clients_read on public.assistant_thread_clients for select to authenticated using (
  exists (select 1 from public.assistant_threads t where t.id = thread_id)
);

-- 2. Deleting with the client or the coach ------------------------------------------------------------------------------

-- Deletes chats because a client left, and counts them for each coach. In a cascade from a chat, a coach or a workspace
-- the chats are already gone, so nothing is counted.
create function private.assistant_chats_forget(p_threads uuid[]) returns void
language sql volatile security definer set search_path = '' as $$
  with gone as (
    delete from public.assistant_threads t where t.id = any (p_threads) returning t.workspace_id, t.user_id
  )
  insert into public.assistant_chat_notices as n (workspace_id, user_id, client_removed)
  select g.workspace_id, g.user_id, count(*)::integer from gone g
  join public.workspaces w on w.id = g.workspace_id
  join auth.users u on u.id = g.user_id
  group by g.workspace_id, g.user_id
  on conflict (workspace_id, user_id) do update set client_removed = n.client_removed + excluded.client_removed;
$$;

create function private.assistant_chat_client_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assistant_chats_forget(array(select distinct g.thread_id from gone g));
  return null;
end;
$$;
create trigger assistant_thread_clients_gone after delete on public.assistant_thread_clients
  referencing old table as gone for each statement execute function private.assistant_chat_client_gone();

-- Words only, for finding a full name: no accents, lower case, one space between words and at each end.
create function private.assistant_chat_words(p_text text) returns text
language sql immutable set search_path = '' as $$
  select ' ' || btrim(pg_catalog.regexp_replace(
    pg_catalog.regexp_replace(lower(normalize(coalesce(p_text, ''), NFD)), '[\u0300-\u036f]', '', 'g'), '[^[:alnum:]]+', ' ', 'g')) || ' ';
$$;

-- Chats of the workspace that are linked to the client, or that hold their first and last name. A client with one name
-- only is found by the link: a lone "Will" or "Grace" is an ordinary word.
create function private.assistant_chats_about(p_workspace uuid, p_client uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  with person as (
    select private.assistant_chat_words(p.first_name || ' ' || p.last_name) as name from public.profiles p
    where p.id = p_client and private.assistant_chat_words(p.first_name) <> '  ' and private.assistant_chat_words(p.last_name) <> '  '
  )
  select coalesce(array_agg(t.id), '{}') from public.assistant_threads t
  where t.workspace_id = p_workspace and (
    exists (select 1 from public.assistant_thread_clients c where c.thread_id = t.id and c.client_id = p_client)
    or exists (select 1 from person where strpos(private.assistant_chat_words(t.title || ' ' || t.note), person.name) > 0
      or exists (select 1 from public.assistant_messages m where m.thread_id = t.id and strpos(private.assistant_chat_words(
        concat_ws(' ', m.text, m.card ->> 'title', m.card ->> 'body')), person.name) > 0)));
$$;

-- Someone leaves a workspace or changes role: a coach's own chats there, or the chats about a client.
create function private.assistant_chats_follow_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role in ('owner', 'staff') then
    if tg_op = 'DELETE' or new.role not in ('owner', 'staff') or new.user_id <> old.user_id or new.workspace_id <> old.workspace_id then
      delete from public.assistant_threads t where t.workspace_id = old.workspace_id and t.user_id = old.user_id;
    end if;
  elsif tg_op = 'DELETE' or new.role <> old.role or new.user_id <> old.user_id or new.workspace_id <> old.workspace_id then
    perform private.assistant_chats_forget(private.assistant_chats_about(old.workspace_id, old.user_id));
  end if;
  return null;
end;
$$;
create trigger workspace_members_assistant_chats after delete or update of role, user_id, workspace_id
  on public.workspace_members for each row execute function private.assistant_chats_follow_member();

-- An account is deleted: before the cascades, while the name and the memberships (now or in the past) can still be read.
create function private.assistant_chats_account_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assistant_chats_forget(private.assistant_chats_about(w.workspace_id, old.id))
  from (select m.workspace_id from public.workspace_members m where m.user_id = old.id and m.role = 'client'
    union select p.workspace_id from public.past_clients p where p.user_id = old.id) w;
  return old;
end;
$$;
create trigger on_auth_user_deleted_assistant_chats before delete on auth.users
  for each row execute function private.assistant_chats_account_gone();

-- 3. Nightly clean-up ----------------------------------------------------------------------------------------------------

create function private.assistant_chats_delete_old() returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.assistant_threads t
  where t.last_at <= now() - make_interval(days => coalesce((select c.assistant_chat_days from public.app_config c limit 1), 90));
$$;
select cron.unschedule(jobid) from cron.job where jobname = 'assistant-chats-cleanup';
select cron.schedule('assistant-chats-cleanup', '47 3 * * *', 'select private.assistant_chats_delete_old()');

-- 4. What the website calls ----------------------------------------------------------------------------------------------

-- Saves new messages of one chat, or a card's new outcome, in one step: the chat, then its clients, then the messages.
-- Errors: 42501 no_access; P0002 chat_gone (deleted, or never the caller's); 22023 client_gone (someone in p_clients is
-- not a client now); 54000 chat_full (over 200 messages); 23514 a message that is too long or of an unknown shape.
create function public.assistant_save_chat(
  p_workspace uuid, p_thread uuid, p_new boolean, p_title text, p_note text, p_tainted boolean, p_clients uuid[], p_messages jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_coach uuid := auth.uid();
  v_clients uuid[] := array(select distinct c from unnest(p_clients) c where c is not null);
  v_added integer;
  v_dropped integer := 0;
begin
  perform private.assistant_coach_guard(p_workspace);
  if p_thread is null or coalesce(jsonb_typeof(p_messages), '') <> 'array' or jsonb_array_length(p_messages) not between 1 and 200
    or cardinality(v_clients) > 2000 then
    raise exception 'bad_chat' using errcode = '22023';
  end if;
  -- One save at a time for a coach, so two tabs can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('assistant_chats:' || v_coach::text, 0));

  -- Held until the save ends: a client removed at the same moment waits, and then finds the link and deletes the chat.
  perform 1 from public.workspace_members m
  where m.workspace_id = p_workspace and m.role = 'client' and m.user_id = any (v_clients)
  order by m.user_id for key share;
  if (select count(*) from public.workspace_members m
      where m.workspace_id = p_workspace and m.role = 'client' and m.user_id = any (v_clients)) <> cardinality(v_clients) then
    raise exception 'client_gone' using errcode = '22023';
  end if;

  if p_new then
    insert into public.assistant_threads (id, workspace_id, user_id, title) values (p_thread, p_workspace, v_coach, p_title)
    on conflict (id) do nothing;
  end if;
  update public.assistant_threads t set note = coalesce(p_note, ''), tainted = t.tainted or coalesce(p_tainted, false)
  where t.id = p_thread and t.user_id = v_coach and t.workspace_id = p_workspace;
  if not found then
    raise exception 'chat_gone' using errcode = 'P0002';
  end if;
  insert into public.assistant_thread_clients (thread_id, client_id) select p_thread, c from unnest(v_clients) c
  on conflict do nothing;

  -- Only a card changes after it is saved.
  update public.assistant_messages m set card = x.card
  from jsonb_to_recordset(p_messages) as x(id uuid, role text, card jsonb)
  where m.thread_id = p_thread and m.id = x.id and m.role = 'card' and x.role = 'card' and m.card is distinct from x.card;
  insert into public.assistant_messages (thread_id, id, role, text, card)
  select p_thread, (e.v ->> 'id')::uuid, e.v ->> 'role', coalesce(e.v ->> 'text', ''), nullif(e.v -> 'card', 'null'::jsonb)
  from jsonb_array_elements(p_messages) with ordinality as e(v, n) order by e.n
  on conflict (thread_id, id) do nothing;
  get diagnostics v_added = row_count;
  if (select count(*) from public.assistant_messages m where m.thread_id = p_thread) > 200 then
    raise exception 'chat_full' using errcode = '54000';
  end if;
  if v_added > 0 then
    update public.assistant_threads t set last_at = now() where t.id = p_thread;
  end if;

  if p_new then
    with gone as (
      delete from public.assistant_threads t where t.user_id = v_coach and t.id <> p_thread and t.id not in (
        select k.id from public.assistant_threads k where k.user_id = v_coach and k.id <> p_thread
        order by k.last_at desc, k.created_at desc limit 29)
      returning t.workspace_id
    ), told as (
      insert into public.assistant_chat_notices as n (workspace_id, user_id, dropped)
      select g.workspace_id, v_coach, count(*)::integer from gone g group by g.workspace_id
      on conflict (workspace_id, user_id) do update set dropped = n.dropped + excluded.dropped
    )
    select count(*) into v_dropped from gone;
  end if;
  return jsonb_build_object('dropped', v_dropped);
end;
$$;
comment on function public.assistant_save_chat(uuid, uuid, boolean, text, text, boolean, uuid[], jsonb) is
  'Saves the caller''s own Sova chat (the coach''s words, Sova''s text, card outcomes; never tool results). Caller must be '
  'a coach with Sova in this workspace and a secure session.';

-- The numbers for the line above the list, once.
create function public.assistant_take_chat_notices(p_workspace uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row public.assistant_chat_notices;
begin
  perform private.assistant_coach_guard(p_workspace);
  delete from public.assistant_chat_notices n where n.workspace_id = p_workspace and n.user_id = (select auth.uid()) returning * into v_row;
  return jsonb_build_object('dropped', coalesce(v_row.dropped, 0), 'client_removed', coalesce(v_row.client_removed, 0));
end;
$$;
comment on function public.assistant_take_chat_notices(uuid) is
  'How many of the caller''s own saved chats were dropped (over 30) or deleted with a client since they last asked. Numbers only.';

revoke execute on function private.assistant_chats_forget(uuid[]), private.assistant_chat_client_gone(), private.assistant_chat_words(text),
  private.assistant_chats_about(uuid, uuid), private.assistant_chats_follow_member(), private.assistant_chats_account_gone(),
  private.assistant_chats_delete_old() from public, anon, authenticated, service_role;
revoke execute on function public.assistant_save_chat(uuid, uuid, boolean, text, text, boolean, uuid[], jsonb),
  public.assistant_take_chat_notices(uuid) from public, anon, service_role;
grant execute on function public.assistant_save_chat(uuid, uuid, boolean, text, text, boolean, uuid[], jsonb),
  public.assistant_take_chat_notices(uuid) to authenticated;

-- 5. Counts: the admin "Delete coach" preview and the daily health check -------------------------------------------------

-- As in 20261110004000_admin_coach.sql, plus how many Sova chats go with the workspace (a number, never their content).
create or replace function private.admin_workspace_counts(p_ws uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'clients', (select count(*) from public.workspace_members m where m.workspace_id = p_ws and m.role = 'client'),
    'staff', (select count(*) from public.workspace_members m where m.workspace_id = p_ws and m.role = 'staff'),
    'programs', (select count(*) from public.programs p where p.workspace_id = p_ws),
    'workouts', (select count(*) from public.workouts w where w.workspace_id = p_ws and w.client_id is null),
    'shared_meals', (select count(*) from public.coach_meals c where c.workspace_id = p_ws),
    'custom_exercises', (select count(*) from public.exercises e where e.workspace_id = p_ws),
    'logs', (select count(*) from public.workout_logs l where l.workspace_id = p_ws),
    'messages', (select count(*) from public.messages x where x.workspace_id = p_ws),
    'posts', (select count(*) from public.community_posts x where x.workspace_id = p_ws),
    'assistant_chats', (select count(*) from public.assistant_threads t where t.workspace_id = p_ws));
$$;

-- As in 20261204400000_daily_health_check.sql, plus one line: assistant_chats_mb.
create or replace function private.health_run(p_manual boolean default false) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_run timestamptz := clock_timestamp();
  v_now timestamptz := clock_timestamp();
  v_n numeric;
  v_b numeric;
  v_m numeric;
  v_dev48 integer;
  v_dev_all integer;
  v_active48 integer;
  v_min integer;
  v_bytes bigint;
  v_stale text[];
  v_never text[];
  r record;
begin
  -- push: devices alive
  select count(*) filter (where updated_at >= v_now - interval '48 hours'), count(*)
    into v_dev48, v_dev_all from public.push_devices;
  select count(*) into v_active48 from auth.users where last_sign_in_at >= v_now - interval '48 hours';
  perform private.health_put(v_run, 'push_devices_fresh', v_dev48, v_dev_all,
    case when v_dev48 = 0 and v_dev_all > 0 and v_active48 > 0 then 'fail' else 'ok' end,
    jsonb_build_object('devices_total', v_dev_all, 'signed_in_48h', v_active48));

  -- push: bad outcomes, today vs the 7 days before
  select count(*) filter (where created_at >= v_now - interval '24 hours') as n24,
         count(*) filter (where created_at >= v_now - interval '24 hours' and outcome in ('no_device', 'failed', 'expired')) as bad24,
         count(*) filter (where created_at < v_now - interval '24 hours') as n7,
         count(*) filter (where created_at < v_now - interval '24 hours' and outcome in ('no_device', 'failed', 'expired')) as bad7
    into r
  from public.push_outbox where created_at >= v_now - interval '8 days' and outcome is not null;
  v_n := r.n24; v_m := r.bad24;
  v_b := case when r.n7 > 0 then round(r.bad7::numeric / r.n7, 3) end;
  perform private.health_put(v_run, 'push_bad_outcomes', case when v_n > 0 then round(v_m / v_n, 3) end, v_b,
    private.health_push_status(v_n::integer, case when v_n > 0 then v_m / v_n else 0 end, v_b),
    jsonb_build_object('pushes_24h', v_n, 'bad_24h', v_m, 'pushes_prior_7d', r.n7));

  -- push: newest build
  select max(app_build) filter (where updated_at >= v_now - interval '48 hours'), max(app_build)
    into v_n, v_b from public.push_devices;
  select c.ios_min_build into v_min from public.app_config c limit 1;
  perform private.health_put(v_run, 'app_build', v_n, v_b,
    case when v_n is not null and coalesce(v_min, 0) > 0 and v_n < v_min then 'warn' else 'ok' end,
    jsonb_build_object('min_build', coalesce(v_min, 0), 'newest_ever', v_b));

  -- people active today vs the average of earlier runs (no per-day sign-in history exists)
  select count(*) into v_n from (
    select id from auth.users where last_sign_in_at >= v_now - interval '24 hours'
    union
    select user_id from public.push_devices where updated_at >= v_now - interval '24 hours') u;
  select round(avg(h.value), 2) into v_b from public.health_checks h
  where h.check_key = 'active_users_24h' and not h.manual and h.run_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'active_users_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 3, 0.5));

  -- workouts
  select count(*) filter (where finished_at >= v_now - interval '24 hours'),
         round(count(*) filter (where finished_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b
  from public.workout_logs where status = 'completed' and finished_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'workouts_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 2, 0.4));

  -- A coach take-over or hand-back adds 1000 to the phone's counter, so only the part under 1000 counts.
  select count(*), max(revision) into v_n, v_m from public.workout_logs
  where revision % 1000 > 500 and updated_at >= v_now - interval '7 days';
  perform private.health_put(v_run, 'workout_revisions', v_n, 500, case when v_n > 0 then 'warn' else 'ok' end,
    jsonb_build_object('logs_over_500', v_n, 'max_revision', v_m));

  -- activity counts, today vs the 7-day daily average
  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from storage.objects where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'uploads_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.messages where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'messages_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.community_posts where created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'posts_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  select count(*) filter (where created_at >= v_now - interval '24 hours'),
         round(count(*) filter (where created_at < v_now - interval '24 hours') / 7.0, 2)
    into v_n, v_b from public.body_metrics where source = 'apple_health' and created_at >= v_now - interval '8 days';
  perform private.health_put(v_run, 'apple_health_24h', v_n, v_b, private.health_drop_status(v_n, v_b, 5, 0.25));

  -- size against the Free limits
  v_bytes := pg_database_size(current_database());
  v_n := round(v_bytes * 100.0 / (500 * 1024 * 1024), 1);
  perform private.health_put(v_run, 'db_size', v_n, 70, private.health_pct_status(v_n),
    jsonb_build_object('mb', round(v_bytes / 1048576.0, 1), 'limit_mb', 500));
  -- Saved Sova chats, in MB. WARN: the database is over 300 MB while they are kept longer than 30 days.
  select c.assistant_chat_days into v_min from public.app_config c limit 1;
  v_n := round((pg_total_relation_size('public.assistant_threads') + pg_total_relation_size('public.assistant_messages')
    + pg_total_relation_size('public.assistant_thread_clients')) / 1048576.0, 1);
  perform private.health_put(v_run, 'assistant_chats_mb', v_n, null,
    case when v_bytes > 300 * 1024 * 1024 and coalesce(v_min, 90) > 30 then 'warn' else 'ok' end,
    jsonb_build_object('keep_days', coalesce(v_min, 90), 'db_warn_mb', 300));
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into v_bytes from storage.objects;
  v_n := round(v_bytes * 100.0 / (1024 * 1024 * 1024), 1);
  perform private.health_put(v_run, 'storage_size', v_n, 70, private.health_pct_status(v_n),
    jsonb_build_object('mb', round(v_bytes / 1048576.0, 1), 'limit_mb', 1024));

  -- scheduled jobs: a success within 2x the interval (at least 15 minutes)
  for r in
    select j.jobname, private.health_cron_interval(j.schedule) as mins,
      (select max(d.end_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded') as last_ok,
      exists (select 1 from cron.job_run_details d where d.jobid = j.jobid) as ran
    from cron.job j where j.active and j.jobname is not null
  loop
    if r.last_ok is null then
      if r.ran then v_never := v_never || r.jobname; end if;
    elsif r.last_ok < v_now - greatest(2 * r.mins, 15) * interval '1 minute' then
      v_stale := v_stale || r.jobname;
    end if;
  end loop;
  perform private.health_put(v_run, 'cron_jobs', coalesce(cardinality(v_stale), 0) + coalesce(cardinality(v_never), 0), 0,
    case when v_stale is null and v_never is null then 'ok' else 'fail' end,
    jsonb_build_object('stale', coalesce(to_jsonb(v_stale), '[]'), 'never_succeeded', coalesce(to_jsonb(v_never), '[]')));

  -- retention
  delete from public.health_checks where run_at < v_now - interval '90 days';
  -- Keep each job's newest success however old, so a job that stopped running can still be flagged.
  delete from cron.job_run_details d where d.end_time < v_now - interval '7 days'
    and d.runid not in (select distinct on (k.jobid) k.runid from cron.job_run_details k
                        where k.status = 'succeeded' order by k.jobid, k.end_time desc);
  if p_manual then
    update public.health_checks set manual = true where run_at = v_run;
  end if;
  return v_run;
end;
$$;
