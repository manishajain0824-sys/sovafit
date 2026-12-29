-- Private chat actions, part 1 (plan ~/sovafit-ops/plans/chat-actions.md §3): reactions and editing in coach-client chats.
-- Same shape as the group version (20261229221000). Delete, the fallback words and photo trash are a later migration.
--
--   message_reactions     one row per person and message, holding one of the six reaction keys, or null once taken
--                         off. Nobody writes it directly: set_message_reaction does.
--   messages.edited_at    set by edit_message.
--   messages.deleted_at   added now and set only by the later delete migration; react and edit already refuse a
--                         deleted message.
--   private.can_see_message(messages)  the one place that says who may see a message (today: who may read its
--                         conversation). Gym rules change it later, not the functions.
--
-- Rules, all enforced here (the apps only decide what to offer):
--   react   anyone who can post in the conversation (the client, the workspace's coaches), on a message they can see,
--           not deleted; 30 changes a minute. While the lock-out is on, nobody reacts in a paused client's chat.
--   edit    only the sender, in a conversation they can post in, not deleted, within 15 minutes of the server's
--           created_at, text of 1 to 4000 characters. A message that is only photos stays photos only; photos never
--           change. No push goes out (messages_push is insert-only).
--   read    a reaction is visible exactly when its message is (the exists runs under messages' own policy, so a
--           removed or paused client sees nothing).
-- Earlier words are not kept: only group messages keep them (shown only in a report); private chats have no report path.
-- Refusals: 42501 for anything the caller may not see or post; PT429 client_paused for a coach in a paused client's
-- chat (as sending does); 22023 with a hint for what they can see but not do: message_gone, edit_too_late, bad_body,
-- bad_reaction.

set local lock_timeout = '5s';

alter table public.messages add column edited_at timestamptz, add column deleted_at timestamptz;

create table public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages on delete cascade,
  conversation_id uuid not null references public.conversations on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  -- null = taken off (a Realtime DELETE event carries no access check, an UPDATE does).
  reaction text check (reaction in ('heart', 'muscle', 'fire', 'clap', 'laugh', 'party')),
  updated_at timestamptz not null default now(),
  constraint message_reactions_one_each unique (message_id, user_id)
);
create index message_reactions_conversation_idx on public.message_reactions (conversation_id);
create index message_reactions_workspace_idx on public.message_reactions (workspace_id);
create index message_reactions_user_idx on public.message_reactions (user_id);

-- ---------- Privileges and row level security ----------

revoke all on table public.message_reactions from public, anon, authenticated;
grant select on public.message_reactions to authenticated;
grant select, insert, update, delete on public.message_reactions to service_role;

alter table public.message_reactions enable row level security;

create policy message_reactions_select on public.message_reactions for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (select 1 from public.messages m where m.id = message_id));

create policy coach_two_step on public.message_reactions as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- A paused client is refused like on messages (the functions below also stop them earlier).
create trigger billing_client_lock before insert or update or delete on public.message_reactions
  for each row execute function private.billing_client_lock_guard();
create trigger billing_client_lock_delete before delete on public.message_reactions
  for each statement execute function private.billing_client_lock_guard();

-- ---------- Functions ----------

-- Who may see a message. Today exactly who may read its conversation (the client while a current client, the
-- workspace's coaches). Definer: it reads the conversation whatever the caller's policies say.
create function private.can_see_message(m public.messages) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_read_conversation(m.conversation_id);
$$;
revoke execute on function private.can_see_message(public.messages) from public, anon, authenticated, service_role;

-- Loads and locks a message for an action by the caller. Raises 42501 unless the caller could see it and may post in
-- its conversation (so a paused or removed client learns nothing), then message_gone when it is deleted, then client_paused for a coach
-- in a paused client's chat while the lock-out is on.
create function private.message_for_action(p_id uuid) returns public.messages
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.messages%rowtype;
  v_ws uuid;
  v_client uuid;
begin
  select * into v_msg from public.messages m where m.id = p_id for update;
  if not found or (select auth.uid()) is null or not private.can_see_message(v_msg) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not public.can_post_to_conversation(v_msg.conversation_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    raise exception 'That message was deleted' using errcode = '22023', hint = 'message_gone';
  end if;
  -- A paused client cannot post (can_post_to_conversation), but their coach could: stop that too, as sending does.
  if private.client_lock_on() then
    select c.workspace_id, c.client_id into v_ws, v_client from public.conversations c where c.id = v_msg.conversation_id;
    if private.is_paused(v_ws, v_client) then
      raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
        detail = 'This client is paused, so messaging is paused too. Make them active (or upgrade) to message them.';
    end if;
  end if;
  return v_msg;
end;
$$;
revoke execute on function private.message_for_action(uuid) from public, anon, authenticated, service_role;

-- Set my reaction to a message, or take it off with null. One per person: a new key replaces the old one.
create function public.set_message_reaction(p_message_id uuid, p_reaction text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.messages%rowtype;
begin
  if p_reaction is not null and p_reaction not in ('heart', 'muscle', 'fire', 'clap', 'laugh', 'party') then
    raise exception 'Unknown reaction' using errcode = '22023', hint = 'bad_reaction';
  end if;
  v_msg := private.message_for_action(p_message_id);
  if not private.rate_take('message_reaction:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'Too many reactions right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  if p_reaction is null then
    update public.message_reactions r set reaction = null, updated_at = clock_timestamp()
    where r.message_id = v_msg.id and r.user_id = v_uid and r.reaction is not null;
  else
    insert into public.message_reactions as r (message_id, conversation_id, workspace_id, user_id, reaction, updated_at)
    values (v_msg.id, v_msg.conversation_id, v_msg.workspace_id, v_uid, p_reaction, clock_timestamp())
    on conflict (message_id, user_id) do update set reaction = excluded.reaction, updated_at = excluded.updated_at
      where r.reaction is distinct from excluded.reaction;
  end if;
end;
$$;

-- Change the words of my own message, within 15 minutes of when the server stored it.
create function public.edit_message(p_message_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.messages%rowtype;
begin
  v_msg := private.message_for_action(p_message_id);
  if v_msg.sender_id <> (select auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.created_at <= clock_timestamp() - interval '15 minutes' then
    raise exception 'Too late to edit' using errcode = '22023', hint = 'edit_too_late';
  end if;
  if not private.rate_take('message_edit:' || (select auth.uid())::text, interval '1 minute', 10) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'Too many edits right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  -- A photo-only message stays photo-only.
  if p_body is null or p_body !~ '\S' or char_length(p_body) > 4000 or v_msg.body !~ '\S' then
    raise exception 'Bad message text' using errcode = '22023', hint = 'bad_body';
  end if;
  if p_body = v_msg.body then
    return;
  end if;
  update public.messages m set body = p_body, edited_at = clock_timestamp() where m.id = v_msg.id;
end;
$$;

revoke execute on function public.set_message_reaction(uuid, text), public.edit_message(uuid, text) from public, anon;
grant execute on function public.set_message_reaction(uuid, text), public.edit_message(uuid, text) to authenticated;

-- ---------- Realtime (idempotent; a no-op where the publication does not exist) ----------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public'
                       and tablename = 'message_reactions') then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end;
$$;
