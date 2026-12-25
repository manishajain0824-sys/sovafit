-- Group chat actions, part 2: delete your own message. No table changes; nothing is rewritten or deleted when this runs.
--
--   delete      delete_own_group_message(message): the sender only, at any time, also in an archived group. The row stays
--               without its words and photos (so a phone's retry of the same client_msg_id cannot bring it back and a
--               report keeps its link); its reactions go. Deleting it again succeeds. A message a coach removed is
--               refused with message_gone; anything the caller cannot see, or did not send, is a plain 42501.
--   members     now see an empty row for a message its own sender deleted (sender and time, no words). A message a
--               coach removed from someone else stays hidden from members, as before.
--   earlier words (private.group_message_edits) go with the message, whether its sender deletes it or a coach removes it,
--               unless it has a report, open or closed. Then they stay, and the last words are kept with them, for a
--               coach, through chat_report_earlier_words.
--   30 days     a nightly job deletes earlier words 30 days after the edit, and everything kept of a deleted message, when
--               the message has no report (any more). Words of a message with a report are never touched.
--   reports     the person who made a report can no longer read it back: it keeps the reported words, which are for the
--               coach once the message is deleted. No app reads it as the reporter.
--   photos      files are unreadable at once (links already issued work for up to 10 minutes more) and are deleted by the
--               next hourly prune, which calls send-push only while a trashed file is waiting.

set local lock_timeout = '5s';

-- ---------- Loading a message for an action ----------

-- Loads and locks a message for the caller, deleted or not. Raises 42501 unless they could see it were it not deleted.
create function private.group_message_locked(p_id uuid) returns public.group_messages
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
  return v_msg;
end;
$$;
revoke execute on function private.group_message_locked(uuid) from public, anon, authenticated, service_role;

-- Same rules as in 20261224160000_group_reactions.sql; the first half moved to group_message_locked, which delete shares.
create or replace function private.group_message_for_action(p_id uuid) returns public.group_messages
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.group_messages%rowtype;
begin
  v_msg := private.group_message_locked(p_id);
  if v_msg.deleted_at is not null then
    raise exception 'That message was deleted' using errcode = '22023', hint = 'message_gone';
  end if;
  if not public.can_post_group(v_msg.group_id) then
    raise exception 'This group is archived' using errcode = '22023', hint = 'group_archived';
  end if;
  return v_msg;
end;
$$;

-- ---------- Emptying a message (its sender's delete, a coach's Remove, a report closed as removed) ----------

-- Same as 20261214800100_group_chats.sql, plus the words: with a report, the last ones are kept next to the earlier ones;
-- without one, the earlier ones go. The lock makes a report under way finish first (it holds a key share lock), so the
-- check below sees it. A repeat keeps nothing new: the body is empty by then.
create or replace function private.group_remove_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.group_messages gm where gm.id = p_id for update;
  if exists (select 1 from public.chat_reports r where r.group_message_id = p_id) then
    insert into private.group_message_edits (message_id, workspace_id, body)
    select gm.id, gm.workspace_id, gm.body from public.group_messages gm where gm.id = p_id and gm.body ~ '\S';
  else
    delete from private.group_message_edits e where e.message_id = p_id;
  end if;
  insert into private.group_photo_trash (name)
  select unnest(gm.image_paths) from public.group_messages gm where gm.id = p_id
  on conflict (name) do nothing;
  update public.group_messages gm
  set deleted_at = coalesce(gm.deleted_at, now()), deleted_by = coalesce(gm.deleted_by, (select auth.uid())),
      body = '', image_paths = '{}'
  where gm.id = p_id;
end;
$$;

-- ---------- Delete my own message ----------

create function public.delete_own_group_message(p_message_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.group_messages%rowtype;
begin
  v_msg := private.group_message_locked(p_message_id);
  if v_msg.sender_id <> v_uid then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_msg.deleted_at is not null then
    if v_msg.deleted_by = v_uid then
      return;
    end if;
    raise exception 'That message was deleted' using errcode = '22023', hint = 'message_gone';
  end if;
  perform private.group_remove_message(v_msg.id);
  delete from public.group_message_reactions r where r.message_id = v_msg.id;
end;
$$;
revoke execute on function public.delete_own_group_message(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_own_group_message(uuid) to authenticated;

-- ---------- Who sees what ----------

-- Same as 20261214800100_group_chats.sql, but a member also gets the emptied row of a message its sender deleted.
alter policy group_messages_select on public.group_messages
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or ((deleted_at is null or deleted_by = sender_id)
      and group_id = any ((select public.my_group_ids())::uuid[])
      and exists (select 1 from public.group_chat_members m
                  where m.group_id = group_messages.group_id and m.user_id = (select auth.uid())
                    and m.removed_at is null and m.joined_at <= group_messages.created_at)
      and not exists (select 1 from public.community_blocks b
                      where b.workspace_id = group_messages.workspace_id and b.blocker_id = (select auth.uid())
                        and b.blocked_id = group_messages.sender_id)));

-- Coaches only (the reporter's branch is gone).
alter policy chat_reports_select on public.chat_reports
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));

-- Same as 20261214800200_group_chat_moderation.sql, plus "for key share": a report made while its message is being
-- deleted waits, then finds it deleted. Without it the report could be stored just after the earlier words went.
create or replace function public.report_group_message(p_id uuid, p_reason text, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  v_msg public.group_messages%rowtype;
  v_id uuid;
begin
  select * into v_msg from public.group_messages gm where gm.id = p_id for key share;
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

-- ---------- Earlier words nobody reported: 30 days ----------

-- Deletes kept words of messages without a report: 30 days after the edit, or at once when the message is deleted (its
-- report went with the reporter's account). Up to 5,000 messages a night; the rest waits for the next. The messages are
-- locked first and the reports checked again after that, so a report made at the same moment keeps its words; a message
-- somebody is busy with is left for the next night. Returns how many versions went.
create function private.group_words_expire() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_n integer;
begin
  v_ids := array(
    select gm.id from public.group_messages gm
    where exists (select 1 from private.group_message_edits e
                  where e.message_id = gm.id
                    and (gm.deleted_at is not null or e.replaced_at < now() - interval '30 days'))
      and not exists (select 1 from public.chat_reports r where r.group_message_id = gm.id)
    limit 5000
    for update of gm skip locked
  );
  delete from private.group_message_edits e
  using public.group_messages gm
  where gm.id = any (v_ids) and e.message_id = gm.id
    and (gm.deleted_at is not null or e.replaced_at < now() - interval '30 days')
    and not exists (select 1 from public.chat_reports r where r.group_message_id = gm.id);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function private.group_words_expire() from public, anon, authenticated, service_role;

-- 03:44 is shared with no other job.
select cron.unschedule(jobid) from cron.job where jobname = 'group-words-expire';
select cron.schedule('group-words-expire', '44 3 * * *', 'select private.group_words_expire()');

-- ---------- Hourly photo prune ----------

-- Asks send-push to prune only while a trashed file still exists (a name stays in the trash until the nightly
-- group_photo_expire forgets it). The nightly run stays: it also clears unused uploads, group icons and recipe photos.
create function private.group_photo_prune_hourly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from private.group_photo_trash t
    join storage.objects o on o.bucket_id = 'group-chat-images'
      and o.name in (t.name, regexp_replace(t.name, '\.(webp|jpg)$', '-thumb.\1'))
  ) then
    perform public.push_dispatch('group-photo-prune');
  end if;
end;
$$;
revoke execute on function private.group_photo_prune_hourly() from public, anon, authenticated, service_role;

-- Minute 52 is shared with no other job.
select cron.unschedule(jobid) from cron.job where jobname = 'group-photo-prune-hourly';
select cron.schedule('group-photo-prune-hourly', '52 * * * *', 'select private.group_photo_prune_hourly()');
