-- Group chat stage 1, part 2: coach-led group chats (plan ~/sovafit-ops/plans/group-chat-stage1.md §2-5; owner
-- decisions 15 Dec 2026). Separate from the 1:1 tables, so the 1:1 security stays exactly as it is.
--
--   group_chats         one row per group: workspace, name, archived or not. At most 50 live groups per workspace.
--   group_chat_members  the clients in a group (coaches are never stored: every coach of the workspace sees and posts
--                       in every group, owner decision 1). At most 20 current clients per group (decision 2). Removing
--                       or leaving sets removed_at; a re-added client sees only messages from their new joined_at.
--                       The row hangs off the client's workspace membership, so leaving the business ends it at once.
--   group_chat_reads    how far each person (client or coach) has read a group: unread badges (coaches get no push
--                       for group messages, decision 9).
--   group_messages      the same shape as 1:1 messages: text and up to 2 photos (decision 5). Coaches can remove a
--                       message (soft delete: text and photos cleared). reply_to_id and mentions are kept for Stage 2.
--   group-chat-images   private bucket, 1 MB, WebP or JPEG: {workspace}/{group}/{sender}/{uuid}(-thumb).{webp|jpg}.
--
-- Who can do what:
--   coach (owner or staff, two-step)  everything in their workspace's groups, through the functions below.
--   client                            reads and posts in groups they are a current member of (only messages from their
--                                     joined_at; never from people they blocked; never removed messages); leaves,
--                                     mutes and marks read their own membership. Sees co-members only through
--                                     group_member_profiles (first name and photo).
--   paused client (lock on)           nothing (my_group_ids leaves locked workspaces out; writes get client_paused).
--   everyone else                     nothing. Signed-in users have no insert, update or delete on any of these tables
--                                     except inserting a message; every other change goes through a function.
-- Deploy order: this migration before the coach web (PR-2) and phone (PR-3) changes.

set local lock_timeout = '5s';

-- ---------- Tables ----------

create table public.group_chats (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and name ~ '\S'),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  archived_at timestamptz,
  unique (id, workspace_id)
);
create index group_chats_workspace_idx on public.group_chats (workspace_id, last_message_at desc nulls last);
create index group_chats_created_by_idx on public.group_chats (created_by);

create table public.group_chat_members (
  group_id uuid not null,
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  -- Only clients are stored (coaches always take part). Kept as a column so Stage 2 can add roles without a rewrite.
  role text not null default 'client' check (role = 'client'),
  added_by uuid references auth.users on delete set null,
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users on delete set null,
  -- Null or in the past: pushes on. 'infinity': muted until unmuted.
  muted_until timestamptz,
  primary key (group_id, user_id),
  constraint group_chat_members_group_fk foreign key (group_id, workspace_id)
    references public.group_chats (id, workspace_id) on delete cascade,
  constraint group_chat_members_member_fk foreign key (workspace_id, user_id)
    references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index group_chat_members_user_idx on public.group_chat_members (user_id);
create index group_chat_members_workspace_user_idx on public.group_chat_members (workspace_id, user_id);
create index group_chat_members_added_by_idx on public.group_chat_members (added_by);
create index group_chat_members_removed_by_idx on public.group_chat_members (removed_by);

create table public.group_chat_reads (
  group_id uuid not null,
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id),
  constraint group_chat_reads_group_fk foreign key (group_id, workspace_id)
    references public.group_chats (id, workspace_id) on delete cascade,
  constraint group_chat_reads_member_fk foreign key (workspace_id, user_id)
    references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index group_chat_reads_user_idx on public.group_chat_reads (user_id);
create index group_chat_reads_workspace_user_idx on public.group_chat_reads (workspace_id, user_id);

create table public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  -- Copied from the group by a trigger, whatever the insert said.
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- Always the caller on insert (no column privilege, so the default applies).
  sender_id uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  image_paths text[] not null default '{}'
    check (cardinality(image_paths) <= 2 and array_position(image_paths, null) is null),
  -- Generated on the phone/browser; a retry of the same send is a no-op.
  client_msg_id uuid not null default gen_random_uuid(),
  -- Stage 2 (replies, mentions): not writable by signed-in users in Stage 1.
  reply_to_id uuid references public.group_messages on delete set null,
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  -- A coach removed it (moderation): text and photos are cleared.
  deleted_at timestamptz,
  deleted_by uuid references auth.users on delete set null,
  -- Photos older than 90 days are removed (owner decision 8); the text stays.
  images_expired_at timestamptz,
  constraint group_messages_group_fk foreign key (group_id, workspace_id)
    references public.group_chats (id, workspace_id) on delete cascade,
  check (body ~ '\S' or cardinality(image_paths) > 0 or deleted_at is not null or images_expired_at is not null),
  unique (sender_id, client_msg_id)
);
create index group_messages_group_idx on public.group_messages (group_id, created_at, id);
create index group_messages_workspace_idx on public.group_messages (workspace_id);
create index group_messages_reply_to_idx on public.group_messages (reply_to_id);
create index group_messages_deleted_by_idx on public.group_messages (deleted_by);
create index group_messages_images_idx on public.group_messages using gin (image_paths);
create index group_messages_created_idx on public.group_messages (created_at) where cardinality(image_paths) > 0;

-- Photos of removed or expired messages, waiting for the nightly prune (send-push 'group-photo-prune' deletes the files
-- through the Storage API). Main file names only; a thumbnail follows its photo. Nobody but the definer functions here
-- reads it: a name in it is never readable again, not even by its uploader, and can't be posted again.
create table private.group_photo_trash (
  name text primary key,
  trashed_at timestamptz not null default now()
);
revoke all on private.group_photo_trash from public, anon, authenticated, service_role;

-- ---------- Access helpers (definer, so policies can use them without recursion) ----------

-- The groups the caller is a current client member of, leaving out workspaces where they are a locked-out paused
-- client. Computed once per query in policies ((select public.my_group_ids())).
create function public.my_group_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.group_id), '{}'::uuid[])
  from public.group_chat_members m
  where m.user_id = (select auth.uid()) and m.removed_at is null
    and m.workspace_id <> all ((select public.my_locked_workspaces())::uuid[]);
$$;

-- Read: a coach of the group's workspace, or a current member.
create function public.can_read_group(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_chats g
    where g.id = p_group_id
      and (public.is_coach_of(g.workspace_id) or g.id = any (public.my_group_ids()))
  );
$$;

-- Post: the same, and the group is not archived.
create function public.can_post_group(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_chats g
    where g.id = p_group_id and g.archived_at is null
      and (public.is_coach_of(g.workspace_id) or g.id = any (public.my_group_ids()))
  );
$$;

-- True when the caller may see this message: a coach of its workspace; or a current member, for a message that is
-- not removed, was sent since they (re)joined, and whose sender they have not blocked.
create function private.can_see_group_message(p_msg public.group_messages) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_coach_of(p_msg.workspace_id)
    or (p_msg.deleted_at is null
      and p_msg.group_id = any (public.my_group_ids())
      and exists (select 1 from public.group_chat_members m
                  where m.group_id = p_msg.group_id and m.user_id = (select auth.uid()) and m.removed_at is null
                    and m.joined_at <= p_msg.created_at)
      and not public.has_blocked(p_msg.workspace_id, p_msg.sender_id));
$$;

-- Storage names: {workspace}/{group}/{sender}/{uuid}(-thumb).{webp|jpg}. False (never an error) for anything else.
create function private.group_image_name_ok(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$', false);
$$;
revoke execute on function private.group_image_name_ok(text) from public, anon, authenticated, service_role;

-- Upload: into {workspace}/{group}/{caller}/ of a group the caller can post in, at most 100 files a day per folder
-- (2 photos and their thumbnails per message), so uploads that never become a message can't fill the free storage.
create function public.can_upload_group_image(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_group uuid;
begin
  if not private.group_image_name_ok(p_name) or split_part(p_name, '/', 3) <> (select auth.uid())::text then
    return false;
  end if;
  v_group := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from public.group_chats g
                 where g.id = v_group and g.workspace_id::text = split_part(p_name, '/', 1))
     or not public.can_post_group(v_group) then
    return false;
  end if;
  if (select count(*) from storage.objects o
      where o.bucket_id = 'group-chat-images'
        and o.name like left(p_name, 111) || '%'
        and o.created_at > now() - interval '1 day') >= 100 then
    raise exception 'Too many photos today. Try again tomorrow.' using errcode = '54000', hint = 'too_many_files';
  end if;
  return true;
end;
$$;

-- Read: the uploader's own files while they can post (to show a photo before it is sent), and any file of a message
-- the caller may see (can_see_group_message), unless its photos have expired. A removed message's photos are
-- unreadable at once.
create function public.can_read_group_image(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when not private.group_image_name_ok(p_name) then false
    else
      (split_part(p_name, '/', 3) = (select auth.uid())::text
        and public.can_post_group(split_part(p_name, '/', 2)::uuid)
        and not exists (select 1 from public.group_messages gm
                        where gm.image_paths @> array[regexp_replace(p_name, '-thumb\.(webp|jpg)$', '.\1')])
        and not exists (select 1 from private.group_photo_trash t
                        where t.name = regexp_replace(p_name, '-thumb\.(webp|jpg)$', '.\1')))
      or exists (
        select 1 from public.group_messages gm
        where gm.image_paths @> array[regexp_replace(p_name, '-thumb\.(webp|jpg)$', '.\1')]
          and gm.group_id::text = split_part(p_name, '/', 2)
          and gm.workspace_id::text = split_part(p_name, '/', 1)
          and gm.images_expired_at is null
          and private.can_see_group_message(gm))
  end;
$$;

revoke execute on function public.my_group_ids(), public.can_read_group(uuid), public.can_post_group(uuid),
  public.can_upload_group_image(text), public.can_read_group_image(text) from public, anon;
revoke execute on function private.can_see_group_message(public.group_messages) from public, anon, authenticated, service_role;
grant execute on function public.my_group_ids(), public.can_read_group(uuid), public.can_post_group(uuid),
  public.can_upload_group_image(text), public.can_read_group_image(text) to authenticated, service_role;

-- ---------- Triggers on group_messages ----------

-- Before insert: check the caller may post, copy the workspace, keep photos inside the sender's own folder of this
-- group, and the per-group limit of 60 messages a minute.
create function public.group_messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid;
  v_prefix text;
begin
  -- Signed-in callers: check access first, so a non-member cannot learn whether a group exists.
  if v_uid is not null and not public.can_post_group(new.group_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select g.workspace_id into v_ws from public.group_chats g where g.id = new.group_id;
  if not found then
    raise exception 'Group not found' using errcode = '23503';
  end if;
  new.workspace_id := v_ws;
  if v_uid is not null then
    -- Stage 2 columns and moderation state are never set by an insert from the apps.
    new.reply_to_id := null;
    new.mentions := '{}';
    new.deleted_at := null;
    new.deleted_by := null;
    new.images_expired_at := null;
    new.created_at := now();
  end if;
  v_prefix := v_ws::text || '/' || new.group_id::text || '/' || new.sender_id::text || '/';
  if exists (
    select 1 from unnest(new.image_paths) p
    where left(p, length(v_prefix)) <> v_prefix or not private.group_image_name_ok(p) or p ~ '-thumb\.(webp|jpg)$'
  ) then
    raise exception 'Photos must be inside your folder of this group' using errcode = '23514';
  end if;
  if exists (select 1 from private.group_photo_trash t where t.name = any (new.image_paths)) then
    raise exception 'That photo was removed' using errcode = '23514';
  end if;
  -- A photo belongs to one message: never twice in a message, never in another one (so a sender can't revive a photo
  -- or keep the prune from deleting it). A retry of the same send (same client_msg_id) is not a second use.
  if cardinality(new.image_paths) > 0 and (
    (select count(distinct p) from unnest(new.image_paths) p) <> cardinality(new.image_paths)
    or exists (select 1 from public.group_messages gm
               where gm.image_paths && new.image_paths
                 and not (gm.sender_id = new.sender_id and gm.client_msg_id = new.client_msg_id))) then
    raise exception 'That photo was already sent' using errcode = '23514';
  end if;
  if v_uid is not null and not private.rate_take('group_msgs:' || new.group_id::text, interval '1 minute', 60) then
    raise exception 'rate_limited' using errcode = 'PT429',
      detail = 'This group is very busy right now. Try again in a minute.', hint = 'Wait a minute and try again.';
  end if;
  return new;
end;
$$;

-- After insert: bump the group's inbox sort key.
create function public.group_messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.group_chats g
  set last_message_at = greatest(coalesce(g.last_message_at, new.created_at), new.created_at)
  where g.id = new.group_id;
  return new;
end;
$$;

revoke execute on function public.group_messages_before_insert(), public.group_messages_after_insert()
  from public, anon, authenticated;

create trigger group_messages_before_insert before insert on public.group_messages
  for each row execute function public.group_messages_before_insert();
create trigger group_messages_after_insert after insert on public.group_messages
  for each row execute function public.group_messages_after_insert();
-- Per user: 20 a minute, 300 a day (fires after group_messages_before_insert: triggers run in name order).
create trigger rate_limit_group_messages before insert on public.group_messages
  for each row execute function private.rate_limit_insert('group_messages', '20', '300');
-- A paused client can't post while the billing lock is on (as for every other table a client writes).
create trigger billing_client_lock before insert or update or delete on public.group_messages
  for each row execute function private.billing_client_lock_guard();
create trigger billing_client_lock_delete before delete on public.group_messages
  for each statement execute function private.billing_client_lock_guard();

-- ---------- Grants and RLS ----------

revoke all on table public.group_chats, public.group_chat_members, public.group_chat_reads, public.group_messages
  from public, anon, authenticated;
grant select on public.group_chats, public.group_chat_members, public.group_chat_reads, public.group_messages
  to authenticated;
grant insert (group_id, body, image_paths, client_msg_id) on public.group_messages to authenticated;
grant select, insert, update, delete on public.group_chats, public.group_chat_members, public.group_chat_reads,
  public.group_messages to service_role;

alter table public.group_chats enable row level security;
alter table public.group_chat_members enable row level security;
alter table public.group_chat_reads enable row level security;
alter table public.group_messages enable row level security;

create policy group_chats_select on public.group_chats for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or id = any ((select public.my_group_ids())::uuid[]));

-- Clients read only their own membership row (co-members come from group_member_profiles: name and photo only).
create policy group_chat_members_select on public.group_chat_members for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (user_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));

create policy group_chat_reads_select on public.group_chat_reads for select to authenticated
  using (user_id = (select auth.uid()) and public.can_read_group(group_id));

create policy group_messages_select on public.group_messages for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (deleted_at is null
      and group_id = any ((select public.my_group_ids())::uuid[])
      and exists (select 1 from public.group_chat_members m
                  where m.group_id = group_messages.group_id and m.user_id = (select auth.uid())
                    and m.removed_at is null and m.joined_at <= group_messages.created_at)
      and not exists (select 1 from public.community_blocks b
                      where b.workspace_id = group_messages.workspace_id and b.blocker_id = (select auth.uid())
                        and b.blocked_id = group_messages.sender_id)));

create policy group_messages_insert on public.group_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.can_post_group(group_id));

do $$
declare
  t text;
begin
  foreach t in array array['group_chats', 'group_chat_members', 'group_chat_reads', 'group_messages'] loop
    execute format(
      'create policy coach_two_step on public.%I as restrictive for all to authenticated '
      'using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])) '
      'with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))', t);
  end loop;
end;
$$;

-- ---------- Bucket and storage policies ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-chat-images', 'group-chat-images', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

-- No update or delete policies: photos are never overwritten, and old ones are removed by the 90-day prune (service
-- role). The global restrictive coach_two_step policy on storage.objects also applies (the path starts with the
-- workspace id).
create policy group_chat_images_select on storage.objects for select to authenticated
  using (bucket_id = 'group-chat-images' and public.can_read_group_image(name));
create policy group_chat_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'group-chat-images' and public.can_upload_group_image(name));

-- ---------- Functions (the only way signed-in users change groups) ----------

-- The current client members of p_client_ids in p_workspace, or 22023 when any id isn't one.
create function private.group_check_clients(p_workspace_id uuid, p_client_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_client_ids, '{}')) x;
  if array_position(v_ids, null) is not null or exists (
    select 1 from unnest(v_ids) x
    where not exists (select 1 from public.workspace_members m
                      where m.workspace_id = p_workspace_id and m.user_id = x and m.role = 'client')
  ) then
    raise exception 'Only your current clients can be added' using errcode = '22023', hint = 'not_a_client';
  end if;
  return v_ids;
end;
$$;
revoke execute on function private.group_check_clients(uuid, uuid[]) from public, anon, authenticated, service_role;

-- Adds (or re-adds) clients to a locked group row; group_full (54000) past 20 current clients.
create function private.group_add_members(p_group_id uuid, p_workspace_id uuid, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_added integer;
begin
  if (select count(*) from public.group_chat_members m where m.group_id = p_group_id and m.removed_at is null)
     + (select count(*) from unnest(p_ids) x
        where not exists (select 1 from public.group_chat_members m
                          where m.group_id = p_group_id and m.user_id = x and m.removed_at is null)) > 20 then
    raise exception 'group_full' using errcode = '54000', hint = 'group_full',
      detail = 'A group can have at most 20 clients.';
  end if;
  insert into public.group_chat_members as m (group_id, workspace_id, user_id, added_by)
  select p_group_id, p_workspace_id, x, v_uid from unnest(p_ids) x
  on conflict (group_id, user_id) do update
    set removed_at = null, removed_by = null, joined_at = now(), added_by = excluded.added_by, muted_until = null
    where m.removed_at is not null;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;
revoke execute on function private.group_add_members(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;

-- The group row, locked, when the caller coaches its workspace; 42501 otherwise (nothing leaks).
create function private.group_for_coach(p_group_id uuid) returns public.group_chats
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype;
begin
  select * into v from public.group_chats g where g.id = p_group_id for update;
  if not found or not public.is_coach_of(v.workspace_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return v;
end;
$$;
revoke execute on function private.group_for_coach(uuid) from public, anon, authenticated, service_role;

-- Coach: a new group with these clients (0 to 20). 10 new groups a day per coach, 50 live groups per workspace.
create function public.create_group_chat(p_workspace_id uuid, p_name text, p_client_ids uuid[] default '{}')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_ids uuid[];
  v_id uuid;
begin
  if v_uid is null or p_workspace_id is null or not public.is_coach_of(p_workspace_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'Name the group (up to 60 characters)' using errcode = '22023', hint = 'bad_name';
  end if;
  v_ids := private.group_check_clients(p_workspace_id, p_client_ids);
  -- One creation at a time per workspace, so two coaches can't both take the 50th place.
  perform pg_advisory_xact_lock(hashtextextended('group_chats:' || p_workspace_id::text, 0));
  if (select count(*) from public.group_chats g where g.workspace_id = p_workspace_id and g.archived_at is null) >= 50 then
    raise exception 'group_limit' using errcode = '54000', hint = 'group_limit',
      detail = 'You can have at most 50 groups. Archive one first.';
  end if;
  if not private.rate_take('group_create:' || v_uid::text, interval '1 day', 10) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Try again tomorrow.',
      detail = 'You can create 10 groups a day.';
  end if;
  insert into public.group_chats (workspace_id, name, created_by) values (p_workspace_id, v_name, v_uid)
  returning id into v_id;
  perform private.group_add_members(v_id, p_workspace_id, v_ids);
  return v_id;
end;
$$;

-- Coach: add clients (re-adding a removed one starts their history afresh). Returns how many joined.
create function public.add_group_members(p_group_id uuid, p_client_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
begin
  if v.archived_at is not null then
    raise exception 'This group is archived' using errcode = '22023', hint = 'archived';
  end if;
  return private.group_add_members(v.id, v.workspace_id, private.group_check_clients(v.workspace_id, p_client_ids));
end;
$$;

-- Unsent group pushes of someone who is no longer in the group.
create function private.group_drop_pushes(p_group_id uuid, p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_outbox o
  where o.user_id = p_user and o.group_key = 'group_message:' || p_group_id::text and o.sent_at is null;
$$;
revoke execute on function private.group_drop_pushes(uuid, uuid) from public, anon, authenticated, service_role;

-- Coach: remove a client. They lose access at once (Realtime rechecks RLS on every change).
create function public.remove_group_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
begin
  update public.group_chat_members m set removed_at = now(), removed_by = (select auth.uid())
  where m.group_id = v.id and m.user_id = p_user_id and m.removed_at is null;
  perform private.group_drop_pushes(v.id, p_user_id);
end;
$$;

-- Client: leave a group (owner decision 7). 42501 when not a current member.
create function public.leave_group_chat(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  update public.group_chat_members m set removed_at = now(), removed_by = v_uid
  where m.group_id = p_group_id and m.user_id = v_uid and m.removed_at is null;
  if not found then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.group_drop_pushes(p_group_id, v_uid);
end;
$$;

-- Client: mute pushes for this group until p_until ('infinity' = until unmuted; null = unmute).
create function public.set_group_mute(p_group_id uuid, p_until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if p_until is not null and p_until <= now() then
    raise exception 'Pick a time in the future' using errcode = '22023';
  end if;
  update public.group_chat_members m set muted_until = p_until
  where m.group_id = p_group_id and m.user_id = v_uid and m.removed_at is null
    and p_group_id = any (public.my_group_ids());
  if not found then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_until is not null then
    perform private.group_drop_pushes(p_group_id, v_uid);
  end if;
end;
$$;

-- Anyone who can read the group: read up to now.
create function public.mark_group_read(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid;
begin
  if not public.can_read_group(p_group_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select g.workspace_id into v_ws from public.group_chats g where g.id = p_group_id;
  insert into public.group_chat_reads (group_id, workspace_id, user_id, last_read_at)
  values (p_group_id, v_ws, (select auth.uid()), now())
  on conflict (group_id, user_id) do update
    set last_read_at = greatest(public.group_chat_reads.last_read_at, excluded.last_read_at);
end;
$$;

-- Unread messages per group the caller can read (live groups only): sent by someone else after the caller's read
-- mark (and, for clients, after they joined), not removed, not from someone they blocked. Capped at 99.
create function public.group_unread_counts() returns table (group_id uuid, unread integer)
language sql stable security definer set search_path = '' as $$
  select g.id, least((
    select count(*) from public.group_messages gm
    where gm.group_id = g.id and gm.sender_id <> (select auth.uid()) and gm.deleted_at is null
      and gm.created_at > coalesce((select r.last_read_at from public.group_chat_reads r
                                    where r.group_id = g.id and r.user_id = (select auth.uid())), '-infinity'::timestamptz)
      and gm.created_at >= coalesce((select m.joined_at from public.group_chat_members m
                                     where m.group_id = g.id and m.user_id = (select auth.uid()) and m.removed_at is null),
                                    '-infinity'::timestamptz)
      and not public.has_blocked(gm.workspace_id, gm.sender_id)
  ), 99)::int
  from public.group_chats g
  where g.archived_at is null
    and (g.workspace_id = any (public.my_coach_workspaces()) or g.id = any (public.my_group_ids()))
  order by g.id;
$$;

-- Who is in the group, for someone who can read it: the current client members and the workspace's coaches. First
-- name and photo path only (client_roster_privacy: never email, phone, bio or time zone). Empty for anyone else.
create function public.group_member_profiles(p_group_id uuid)
returns table (user_id uuid, display_name text, avatar_path text, role text)
language sql stable security definer set search_path = '' as $$
  select p.id,
    coalesce(nullif(btrim(p.first_name), ''), nullif(split_part(btrim(coalesce(p.full_name, '')), ' ', 1), ''), ''),
    p.avatar_path, x.role
  from (
    select m.user_id, 'client'::text as role from public.group_chat_members m
    where m.group_id = p_group_id and m.removed_at is null
    union
    select wm.user_id, 'coach'::text from public.group_chats g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.role in ('owner', 'staff')
    where g.id = p_group_id
  ) x
  join public.profiles p on p.id = x.user_id
  where public.can_read_group(p_group_id)
  order by x.role desc, 2, p.id;
$$;

-- Coach: rename.
create function public.rename_group_chat(p_group_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'Name the group (up to 60 characters)' using errcode = '22023', hint = 'bad_name';
  end if;
  update public.group_chats g set name = v_name where g.id = v.id;
end;
$$;

-- Coach: archive (read-only from now on; frees a place under the 50-group cap). Unsent pushes for it are dropped.
create function public.archive_group_chat(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
begin
  update public.group_chats g set archived_at = coalesce(g.archived_at, now()) where g.id = v.id;
  delete from public.push_outbox o where o.group_key = 'group_message:' || v.id::text and o.sent_at is null;
end;
$$;

-- Coach: remove a message (moderation). Its text and photos are cleared; members no longer see it. Its photo files go
-- to the trash: unreadable at once (even to the sender) and deleted by the next nightly prune.
create function private.group_remove_message(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into private.group_photo_trash (name)
  select unnest(gm.image_paths) from public.group_messages gm where gm.id = p_id
  on conflict (name) do nothing;
  update public.group_messages gm
  set deleted_at = coalesce(gm.deleted_at, now()), deleted_by = coalesce(gm.deleted_by, (select auth.uid())),
      body = '', image_paths = '{}'
  where gm.id = p_id;
$$;
revoke execute on function private.group_remove_message(uuid) from public, anon, authenticated, service_role;

create function public.remove_group_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.group_messages gm where gm.id = p_id and public.is_coach_of(gm.workspace_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.group_remove_message(p_id);
end;
$$;

revoke execute on function public.create_group_chat(uuid, text, uuid[]), public.add_group_members(uuid, uuid[]),
  public.remove_group_member(uuid, uuid), public.leave_group_chat(uuid), public.set_group_mute(uuid, timestamptz),
  public.mark_group_read(uuid), public.group_unread_counts(), public.group_member_profiles(uuid),
  public.rename_group_chat(uuid, text), public.archive_group_chat(uuid), public.remove_group_message(uuid)
  from public, anon;
grant execute on function public.create_group_chat(uuid, text, uuid[]), public.add_group_members(uuid, uuid[]),
  public.remove_group_member(uuid, uuid), public.leave_group_chat(uuid), public.set_group_mute(uuid, timestamptz),
  public.mark_group_read(uuid), public.group_unread_counts(), public.group_member_profiles(uuid),
  public.rename_group_chat(uuid, text), public.archive_group_chat(uuid), public.remove_group_message(uuid)
  to authenticated;

-- ---------- Realtime: new messages only (an open thread subscribes; RLS is checked per subscriber) ----------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_messages') then
    alter publication supabase_realtime add table public.group_messages;
  end if;
end;
$$;
