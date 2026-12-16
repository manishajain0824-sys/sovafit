-- Group chat stage 1, part 1: coach broadcasts (plan ~/sovafit-ops/plans/group-chat-stage1.md §2; owner decisions
-- 15 Dec 2026). A broadcast is one ordinary 1:1 message per recipient, written into each client's own conversation,
-- so a client's reply stays private between them and the coach. Text only in Stage 1.
--
--   broadcasts           one row per send: who, the text, the audience and how many it reached. Coaches only.
--   broadcast_messages   which 1:1 message each recipient got (the coach's "sent to" list). Coaches only.
--   messages.broadcast_label
--                        the coach's per-broadcast choice (owner decision 4): true shows the client a "Broadcast"
--                        label; false (the default) makes it look like any other message. This is the only trace of a
--                        broadcast a client can read: the broadcast id itself lives in broadcast_messages, which
--                        clients can't read, so an unlabelled broadcast is indistinguishable from a normal message.
--
-- Who can do what: a coach (owner or staff, two-step) of the workspace sends through send_broadcast and reads both
-- tables. Clients and everyone else: nothing (no grants beyond select, and select is coach-only by RLS).
--
-- Limits (PT429 'broadcast_limit' unless noted): 1 per minute and 5 per day per coach, 500 deliveries per day per
-- workspace, 200 recipients per broadcast (54000 'broadcast_limit', hint too_many_recipients).
-- Messages written by a broadcast skip the per-user 30/min message limit (it would refuse any broadcast to more than
-- 30 clients); every other message keeps it.
-- Deploy order: this migration before the coach web change that calls send_broadcast (PR-2).

set local lock_timeout = '5s';

-- ---------- Tables ----------

create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  sender_id uuid not null references auth.users on delete cascade,
  body text not null check (char_length(body) <= 4000 and body ~ '\S'),
  show_label boolean not null default false,
  -- {"all": true} or {"picked": n}: what the coach chose. No client ids here (they would outlive a deleted account);
  -- the recipients are in broadcast_messages, which cascades. Stage 2 scheduled sends add their own audience rows.
  audience jsonb not null check (jsonb_typeof(audience) = 'object'),
  recipient_count integer not null default 0 check (recipient_count between 0 and 200),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  -- The coach's request id: a retry of the same send returns the first result.
  client_req_id uuid not null,
  -- Kept for Stage 2 (scheduled broadcasts widen the status check; additive).
  scheduled_for timestamptz,
  status text not null default 'sent' check (status in ('sent')),
  created_at timestamptz not null default now(),
  unique (sender_id, client_req_id)
);
create index broadcasts_workspace_idx on public.broadcasts (workspace_id, created_at desc);
create index broadcasts_sender_created_idx on public.broadcasts (sender_id, created_at);

create table public.broadcast_messages (
  message_id uuid primary key references public.messages on delete cascade,
  broadcast_id uuid not null references public.broadcasts on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade
);
create index broadcast_messages_broadcast_idx on public.broadcast_messages (broadcast_id);
create index broadcast_messages_workspace_idx on public.broadcast_messages (workspace_id);
create index broadcast_messages_client_idx on public.broadcast_messages (client_id);

-- The label flag. No insert or update privilege for signed-in users: only send_broadcast sets it.
alter table public.messages add column broadcast_label boolean not null default false;

-- ---------- Grants and RLS ----------

revoke all on table public.broadcasts, public.broadcast_messages from public, anon, authenticated;
grant select on public.broadcasts, public.broadcast_messages to authenticated;
grant select, insert, update, delete on public.broadcasts, public.broadcast_messages to service_role;
-- The existing column grant list on messages stays (conversation_id, body, image_paths, client_msg_id): the new column
-- is not insertable by signed-in users.

alter table public.broadcasts enable row level security;
alter table public.broadcast_messages enable row level security;

create policy broadcasts_select on public.broadcasts for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.broadcasts as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

create policy broadcast_messages_select on public.broadcast_messages for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coach_two_step on public.broadcast_messages as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------- Rate limits ----------

-- Like private.rate_take, but adds p_n hits at once (all or nothing): the workspace's daily delivery quota.
create function private.rate_take_n(p_key text, p_window interval, p_limit integer, p_n integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_secs double precision := extract(epoch from p_window);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
begin
  if p_n < 1 then
    return true;
  end if;
  if p_n > p_limit then
    return false;
  end if;
  insert into private.rate_counters as c (key, window_start, hits)
  values (p_key, v_start, p_n)
  on conflict (key, window_start) do update set hits = c.hits + p_n
    where c.hits + p_n <= p_limit;
  return found;
end;
$$;
revoke execute on function private.rate_take_n(text, interval, integer, integer)
  from public, anon, authenticated, service_role;

-- True while the caller is inside their own send_broadcast: a broadcast row of theirs was created in this very
-- transaction (created_at defaults to now(), the transaction start). Only send_broadcast can create one (no insert
-- grant), and one API request is one transaction, so nothing else can ride on it.
create function private.in_own_broadcast() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.broadcasts b where b.sender_id = (select auth.uid()) and b.created_at = now()
  );
$$;
revoke execute on function private.in_own_broadcast() from public, anon, authenticated, service_role;

-- Same as private.rate_limit_insert('messages', '30', '1000') (20261128200000_rate_limits.sql), except broadcast
-- messages, which have their own quota in send_broadcast.
create function private.rate_limit_message_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or private.in_own_broadcast() then
    return new;
  end if;
  if not private.rate_take('messages:' || v_uid::text, interval '1 minute', 30)
    or not private.rate_take('messages:' || v_uid::text, interval '1 day', 1000) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'Too many messages right now. Try again in a minute.',
      hint = 'Wait a minute and try again.';
  end if;
  return new;
end;
$$;
revoke execute on function private.rate_limit_message_insert() from public, anon, authenticated, service_role;

drop trigger rate_limit_messages on public.messages;
create trigger rate_limit_messages before insert on public.messages
  for each row execute function private.rate_limit_message_insert();

-- ---------- send_broadcast ----------

-- Sends p_body to the workspace's current clients: all of them (p_client_ids null) or the listed ones (ids that are
-- not a current client of this workspace are skipped without saying why). Paused clients are skipped while the
-- billing lock is on (messaging them is paused). Returns {broadcastId, sent, skipped}. A retry with the same
-- p_client_req_id returns the first result and sends nothing.
create function public.send_broadcast(
  p_workspace_id uuid, p_client_ids uuid[], p_body text, p_client_req_id uuid, p_show_label boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_body, ''));
  v_prev public.broadcasts%rowtype;
  v_requested integer;
  v_recipients uuid[];
  v_id uuid;
  v_client uuid;
  v_conv uuid;
  v_msg uuid;
  v_lock boolean := private.client_lock_on();
begin
  if v_uid is null or p_workspace_id is null or not public.is_coach_of(p_workspace_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_client_req_id is null then
    raise exception 'A request id is required' using errcode = '22023';
  end if;
  if v_body = '' or char_length(v_body) > 4000 then
    raise exception 'Write a message of up to 4000 characters' using errcode = '22023', hint = 'bad_body';
  end if;

  -- One send per coach at a time, so a double tap can't slip past the request-id check.
  perform pg_advisory_xact_lock(hashtextextended('broadcast:' || v_uid::text, 0));
  select * into v_prev from public.broadcasts b where b.sender_id = v_uid and b.client_req_id = p_client_req_id;
  if found then
    return jsonb_build_object('broadcastId', v_prev.id, 'sent', v_prev.recipient_count, 'skipped', v_prev.skipped_count);
  end if;

  select coalesce(array_agg(m.user_id order by m.user_id), '{}') into v_recipients
  from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.role = 'client'
    and (p_client_ids is null or m.user_id = any (p_client_ids))
    and not (v_lock and private.is_paused(p_workspace_id, m.user_id));
  if p_client_ids is null then
    select count(*)::int into v_requested from public.workspace_members m
    where m.workspace_id = p_workspace_id and m.role = 'client';
  else
    select count(distinct x)::int into v_requested from unnest(p_client_ids) x where x is not null;
  end if;

  if cardinality(v_recipients) = 0 then
    raise exception 'No clients to send to' using errcode = '22023', hint = 'no_recipients';
  end if;
  if cardinality(v_recipients) > 200 then
    raise exception 'broadcast_limit' using errcode = '54000', hint = 'too_many_recipients',
      detail = 'A broadcast can go to at most 200 clients.';
  end if;
  if not private.rate_take('broadcast:' || v_uid::text, interval '1 minute', 1)
     or not private.rate_take('broadcast:' || v_uid::text, interval '1 day', 5) then
    raise exception 'broadcast_limit' using errcode = 'PT429', hint = 'broadcasts_per_day',
      detail = 'You can send 5 broadcasts a day, one a minute.';
  end if;
  if not private.rate_take_n('broadcast_ws:' || p_workspace_id::text, interval '1 day', 500,
                             cardinality(v_recipients)) then
    raise exception 'broadcast_limit' using errcode = 'PT429', hint = 'deliveries_per_day',
      detail = 'Broadcasts can reach at most 500 clients a day in total.';
  end if;

  insert into public.broadcasts (workspace_id, sender_id, body, show_label, audience, recipient_count, skipped_count,
    client_req_id)
  values (p_workspace_id, v_uid, v_body, coalesce(p_show_label, false),
    case when p_client_ids is null then jsonb_build_object('all', true)
         else jsonb_build_object('picked', v_requested) end,
    cardinality(v_recipients), greatest(v_requested - cardinality(v_recipients), 0), p_client_req_id)
  returning id into v_id;

  foreach v_client in array v_recipients loop
    -- The conversation, created on first use (as get_or_create_conversation does).
    insert into public.conversations (workspace_id, client_id) values (p_workspace_id, v_client)
    on conflict (workspace_id, client_id) do nothing
    returning id into v_conv;
    if v_conv is null then
      select c.id into v_conv from public.conversations c
      where c.workspace_id = p_workspace_id and c.client_id = v_client;
    end if;
    -- The usual message triggers run: access check, inbox order, billing guard, and the "Coach sent you a message" push.
    insert into public.messages (conversation_id, sender_id, body, client_msg_id, broadcast_label)
    values (v_conv, v_uid, v_body, md5(v_id::text || v_client::text)::uuid, coalesce(p_show_label, false))
    returning id into v_msg;
    insert into public.broadcast_messages (message_id, broadcast_id, workspace_id, client_id)
    values (v_msg, v_id, p_workspace_id, v_client);
    v_conv := null;
  end loop;

  return jsonb_build_object('broadcastId', v_id, 'sent', cardinality(v_recipients),
    'skipped', greatest(v_requested - cardinality(v_recipients), 0));
end;
$$;
revoke execute on function public.send_broadcast(uuid, uuid[], text, uuid, boolean) from public, anon;
grant execute on function public.send_broadcast(uuid, uuid[], text, uuid, boolean) to authenticated;
