-- Group chat stage 1, part 3: reports, blocks and pushes (plan ~/sovafit-ops/plans/group-chat-stage1.md §2-3;
-- owner decisions 6 and 9).
--
-- Blocks: one shared list, community_blocks (decision 6). A client who blocks someone no longer sees their group
-- messages, photos or unread counts, and gets no push for them (group_messages_select, can_read_group_image,
-- group_unread_counts and the push below all check it). can_block_in_community already allows blocking any client of
-- the same workspace and never a coach, so it needs no change.
-- Reports: chat_reports, a separate queue that mirrors community_reports (the reported text is copied), so the
-- community queue and its RLS stay as they are. Reporter and coach read; only the functions write.
-- Push: a new type 'group_message' for clients only (coaches get no push, decision 9). One pending push per group per
-- person, sent 30 seconds after the first message: "New messages in Squad". Names and ids only, never message text.

set local lock_timeout = '5s';

-- ---------- Reports ----------

create table public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  group_id uuid references public.group_chats on delete set null,
  group_message_id uuid references public.group_messages on delete set null,
  reporter_id uuid not null references auth.users on delete cascade,
  target_author_id uuid references auth.users on delete cascade,
  target_body text not null default '' check (char_length(target_body) <= 4000),
  target_image_count smallint not null default 0,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users on delete set null,
  resolution text check (resolution in ('removed', 'kept')),
  check ((resolved_at is null) = (resolution is null))
);
create index chat_reports_queue_idx on public.chat_reports (workspace_id, resolved_at, created_at desc);
create index chat_reports_group_idx on public.chat_reports (group_id);
create index chat_reports_message_idx on public.chat_reports (group_message_id);
create index chat_reports_reporter_idx on public.chat_reports (reporter_id);
create index chat_reports_target_author_idx on public.chat_reports (target_author_id);
create index chat_reports_resolved_by_idx on public.chat_reports (resolved_by);

revoke all on table public.chat_reports from public, anon, authenticated;
grant select on public.chat_reports to authenticated;
grant select, insert, update, delete on public.chat_reports to service_role;
alter table public.chat_reports enable row level security;

create policy chat_reports_select on public.chat_reports for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (reporter_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.chat_reports as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 10 a minute, 50 a day per person (as community reports); a paused client can't report while the lock is on.
create trigger rate_limit_chat_reports before insert on public.chat_reports
  for each row execute function private.rate_limit_insert('chat_reports', '10', '50');
create trigger billing_client_lock before insert or update or delete on public.chat_reports
  for each row execute function private.billing_client_lock_guard();
create trigger billing_client_lock_delete before delete on public.chat_reports
  for each statement execute function private.billing_client_lock_guard();

-- Report a group message the caller can see (not their own). A repeat of an open report by the same person returns
-- it. 42501 for anything the caller can't see (nothing leaks).
create function public.report_group_message(p_id uuid, p_reason text, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  v_msg public.group_messages%rowtype;
  v_id uuid;
begin
  select * into v_msg from public.group_messages gm where gm.id = p_id;
  if v_me is null or not found or not private.can_see_group_message(v_msg) or v_msg.deleted_at is not null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.sender_id = v_me then
    raise exception 'You can''t report your own message' using errcode = '22023';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'inappropriate', 'other') then
    raise exception 'Pick a reason' using errcode = '22023';
  end if;
  select r.id into v_id from public.chat_reports r
  where r.reporter_id = v_me and r.group_message_id = p_id and r.resolved_at is null;
  if found then
    return v_id;
  end if;
  insert into public.chat_reports (workspace_id, group_id, group_message_id, reporter_id, target_author_id,
    target_body, target_image_count, reason, note)
  values (v_msg.workspace_id, v_msg.group_id, v_msg.id, v_me, v_msg.sender_id, v_msg.body,
    cardinality(v_msg.image_paths), p_reason, left(btrim(coalesce(p_note, '')), 500))
  returning id into v_id;
  return v_id;
end;
$$;

-- Coach: close a report. 'removed' removes the message (text and photos cleared); 'kept' leaves it. Every open report
-- about the same message is closed with it.
create function public.resolve_chat_report(p_report_id uuid, p_resolution text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.chat_reports%rowtype;
begin
  select * into r from public.chat_reports x where x.id = p_report_id for update;
  if not found or not public.is_coach_of(r.workspace_id) then
    raise exception 'Only the coach can handle reports' using errcode = '42501';
  end if;
  if p_resolution is null or p_resolution not in ('removed', 'kept') then
    raise exception 'Resolution must be removed or kept' using errcode = '22023';
  end if;
  update public.chat_reports x
  set resolved_at = now(), resolved_by = (select auth.uid()), resolution = p_resolution
  where x.workspace_id = r.workspace_id and x.resolved_at is null
    and (x.id = r.id or (r.group_message_id is not null and x.group_message_id = r.group_message_id));
  if p_resolution = 'removed' and r.group_message_id is not null then
    perform private.group_remove_message(r.group_message_id);
  end if;
end;
$$;

revoke execute on function public.report_group_message(uuid, text, text), public.resolve_chat_report(uuid, text)
  from public, anon;
grant execute on function public.report_group_message(uuid, text, text), public.resolve_chat_report(uuid, text)
  to authenticated;

-- ---------- Push ----------

-- The type lists below mirror PUSH_TYPES in packages/shared/src/push/catalogue.ts
-- (packages/shared/test/push/sql-sync.test.ts reads the newest migration that sets them).
alter table public.push_outbox drop constraint push_outbox_type_check;
alter table public.push_outbox add constraint push_outbox_type_check check (type in (
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'message', 'workout_comment',
  'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'test', 'task_due', 'form_request',
  'checkin_sent', 'checkin_reminder', 'nudge', 'group_message'
));
alter table public.notification_prefs drop constraint notification_prefs_disabled_check;
alter table public.notification_prefs add constraint notification_prefs_disabled_check check (disabled <@ array[
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'still_training', 'message',
  'workout_comment', 'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'task_due',
  'form_request', 'checkin_sent', 'checkin_reminder', 'nudge', 'group_message'
]::text[]);

-- A new group message: one push per current client member who is not the sender, has not muted the group and has
-- not blocked the sender (push_enqueue also requires a current client; billing_push_guard skips paused clients;
-- send-push applies their notification settings and quiet hours). Data: PushData['group_message'].
create function private.push_on_group_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_member uuid;
begin
  select g.name into v_name from public.group_chats g where g.id = new.group_id and g.archived_at is null;
  if not found then
    return null;
  end if;
  for v_member in
    select m.user_id from public.group_chat_members m
    where m.group_id = new.group_id and m.removed_at is null and m.user_id <> new.sender_id
      and (m.muted_until is null or m.muted_until <= now())
      and not exists (select 1 from public.community_blocks b
                      where b.workspace_id = new.workspace_id and b.blocker_id = m.user_id
                        and b.blocked_id = new.sender_id)
  loop
    perform private.push_enqueue(v_member, new.workspace_id, 'group_message', 'group_message:' || new.group_id,
      jsonb_build_object('groupId', new.group_id, 'groupName', v_name), interval '30 seconds', true);
  end loop;
  return null;
end;
$$;
revoke execute on function private.push_on_group_message() from public, anon, authenticated, service_role;
create trigger group_messages_push after insert on public.group_messages
  for each row execute function private.push_on_group_message();
