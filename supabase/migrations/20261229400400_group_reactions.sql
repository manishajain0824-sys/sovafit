-- Group chat actions, part 1 (plan ~/sovafit-ops/plans/chat-actions.md §2): reactions and editing in group chats.
-- Delete is a later migration. Nothing existing is changed or removed.
--
--   group_message_reactions  one row per person and message, holding one of the six reaction keys, or null once taken
--                            off (a Realtime DELETE event carries no access check, an UPDATE does). Nobody writes it
--                            directly: set_group_reaction does.
--   group_messages.edited_at set by edit_group_message.
--
-- Rules, all enforced here (the apps only decide what to offer):
--   react   anyone who can post in the group (members, coaches), on a message they can see, not deleted; the group
--           must not be archived (a reaction cannot be added or taken off there); 30 changes a minute.
--   edit    only the sender, in a group they can post in, not deleted, within 15 minutes of the server's created_at,
--           text of 1 to 4000 characters. Photos never change.
--   read    a reaction is visible exactly when its message is (the exists runs under group_messages' own policy, so
--           removed members, new joiners and a paused client see nothing), and never one of a blocked member's own.
--   earlier words (MJ, 24 Dec 22:17): when an edit really changes the words, the old words are kept in
--           private.group_message_edits (no rights for any app role, not in Realtime). They are readable only through
--           chat_report_earlier_words(report), by a coach of the report's workspace, and only for a report made by a
--           member: a coach's own report never opens a client's earlier words. Every version comes back with its time,
--           also those replaced after the report, because a second report by the same person returns the open one.
--           Nothing is deleted automatically here; a deleted account or message takes them.
-- Refusals: 42501 for anything the caller may not see; 22023 with a hint for what they can see but not do:
--   message_gone, group_archived, edit_too_late, bad_body, bad_reaction.

set local lock_timeout = '5s';

alter table public.group_messages add column edited_at timestamptz;

create table public.group_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.group_messages on delete cascade,
  group_id uuid not null,
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  -- null = taken off.
  reaction text check (reaction in ('heart', 'muscle', 'fire', 'clap', 'laugh', 'party')),
  updated_at timestamptz not null default now(),
  constraint group_message_reactions_group_fk foreign key (group_id, workspace_id)
    references public.group_chats (id, workspace_id) on delete cascade,
  constraint group_message_reactions_one_each unique (message_id, user_id)
);
create index group_message_reactions_group_idx on public.group_message_reactions (group_id, workspace_id);
create index group_message_reactions_workspace_idx on public.group_message_reactions (workspace_id);
create index group_message_reactions_user_idx on public.group_message_reactions (user_id);

-- ---------- Privileges and row level security ----------

revoke all on table public.group_message_reactions from public, anon, authenticated;
grant select on public.group_message_reactions to authenticated;
grant select, insert, update, delete on public.group_message_reactions to service_role;

alter table public.group_message_reactions enable row level security;

create policy group_message_reactions_select on public.group_message_reactions for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (exists (select 1 from public.group_messages gm where gm.id = message_id)
      and not public.has_blocked(workspace_id, user_id)));

create policy coach_two_step on public.group_message_reactions as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- A paused client is refused like on group_messages (the functions below also stop them earlier).
create trigger billing_client_lock before insert or update or delete on public.group_message_reactions
  for each row execute function private.billing_client_lock_guard();
create trigger billing_client_lock_delete before delete on public.group_message_reactions
  for each statement execute function private.billing_client_lock_guard();

-- ---------- Earlier words (private) ----------

create table private.group_message_edits (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.group_messages on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- The words that an edit replaced.
  body text not null,
  replaced_at timestamptz not null default clock_timestamp()
);
create index group_message_edits_message_idx on private.group_message_edits (message_id, replaced_at);
create index group_message_edits_workspace_idx on private.group_message_edits (workspace_id);
revoke all on private.group_message_edits from public, anon, authenticated, service_role;
alter table private.group_message_edits enable row level security;

-- ---------- Functions ----------

-- Loads and locks a message for an action by the caller. Raises 42501 unless the caller could see it were it not
-- deleted, then message_gone when it is deleted. Archived and paused groups are the callers' business.
create function private.group_message_for_action(p_id uuid) returns public.group_messages
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.group_messages%rowtype;
  v_probe public.group_messages%rowtype;
begin
  select * into v_msg from public.group_messages gm where gm.id = p_id for update;
  if not found or (select auth.uid()) is null or not public.can_read_group(v_msg.group_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_probe := v_msg;
  v_probe.deleted_at := null;
  if not private.can_see_group_message(v_probe) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    raise exception 'That message was deleted' using errcode = '22023', hint = 'message_gone';
  end if;
  if not public.can_post_group(v_msg.group_id) then
    raise exception 'This group is archived' using errcode = '22023', hint = 'group_archived';
  end if;
  return v_msg;
end;
$$;
revoke execute on function private.group_message_for_action(uuid) from public, anon, authenticated, service_role;

-- Set my reaction to a message, or take it off with null. One per person: a new key replaces the old one.
create function public.set_group_reaction(p_message_id uuid, p_reaction text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.group_messages%rowtype;
begin
  if p_reaction is not null and p_reaction not in ('heart', 'muscle', 'fire', 'clap', 'laugh', 'party') then
    raise exception 'Unknown reaction' using errcode = '22023', hint = 'bad_reaction';
  end if;
  v_msg := private.group_message_for_action(p_message_id);
  if not private.rate_take('group_reaction:' || v_uid::text, interval '1 minute', 30) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'Too many reactions right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  if p_reaction is null then
    update public.group_message_reactions r set reaction = null, updated_at = clock_timestamp()
    where r.message_id = v_msg.id and r.user_id = v_uid and r.reaction is not null;
  else
    insert into public.group_message_reactions as r (message_id, group_id, workspace_id, user_id, reaction, updated_at)
    values (v_msg.id, v_msg.group_id, v_msg.workspace_id, v_uid, p_reaction, clock_timestamp())
    on conflict (message_id, user_id) do update set reaction = excluded.reaction, updated_at = excluded.updated_at
      where r.reaction is distinct from excluded.reaction;
  end if;
end;
$$;

-- Change the words of my own message, within 15 minutes of when the server stored it.
create function public.edit_group_message(p_message_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.group_messages%rowtype;
begin
  v_msg := private.group_message_for_action(p_message_id);
  if v_msg.sender_id <> (select auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.created_at <= clock_timestamp() - interval '15 minutes' then
    raise exception 'Too late to edit' using errcode = '22023', hint = 'edit_too_late';
  end if;
  if not private.rate_take('group_edit:' || (select auth.uid())::text, interval '1 minute', 10) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'Too many edits right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  if p_body is null or p_body !~ '\S' or char_length(p_body) > 4000 then
    raise exception 'Bad message text' using errcode = '22023', hint = 'bad_body';
  end if;
  if p_body = v_msg.body then
    return;
  end if;
  -- The words being replaced stay private, for a report of this message. Nothing for a photo-only message.
  if v_msg.body ~ '\S' then
    insert into private.group_message_edits (message_id, workspace_id, body)
    values (v_msg.id, v_msg.workspace_id, v_msg.body);
  end if;
  update public.group_messages gm set body = p_body, edited_at = clock_timestamp() where gm.id = v_msg.id;
end;
$$;

-- Coach: all the words a reported message had before it was edited, oldest first; replaced_at shows which came after
-- the report. 42501 unless the report exists, the caller is a coach of its workspace (is_coach_of carries the two-step
-- rule) and the reporter is not an owner or staff member of it.
create function public.chat_report_earlier_words(p_report_id uuid) returns table (body text, replaced_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.chat_reports%rowtype;
begin
  select * into r from public.chat_reports x where x.id = p_report_id;
  if not found or not public.is_coach_of(r.workspace_id) or exists (
    select 1 from public.workspace_members m
    where m.workspace_id = r.workspace_id and m.user_id = r.reporter_id and m.role in ('owner', 'staff')
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select e.body, e.replaced_at from private.group_message_edits e
    where e.message_id = r.group_message_id
    order by e.replaced_at, e.id;
end;
$$;

revoke execute on function public.set_group_reaction(uuid, text), public.edit_group_message(uuid, text),
  public.chat_report_earlier_words(uuid) from public, anon;
grant execute on function public.set_group_reaction(uuid, text), public.edit_group_message(uuid, text),
  public.chat_report_earlier_words(uuid) to authenticated;

-- ---------- Realtime (idempotent; a no-op where the publication does not exist) ----------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public'
                       and tablename = 'group_message_reactions') then
    alter publication supabase_realtime add table public.group_message_reactions;
  end if;
end;
$$;
