-- Group admins and sender pictures (MJ approved 30 Dec 2026; drawing ~/sovafit-ops/feedback/2026-12-30-group-admin).
--
-- A coach makes a client member an admin of ONE group (on the website). An admin of that group can:
--   * rename it (rename_group_chat) and set or remove its picture (can_upload_group_icon, set_group_chat_icon; an admin
--     uploads at most 6 files a day per group, inside the group's 20);
--   * remove members' and other admins' messages (remove_group_message), never a coach's.
-- Only a coach makes or removes admins and adds or removes people. Leaving or being removed ends the admin role; an
-- archived group has no admins (read-only). Everyone in the group sees who is an admin (group_member_profiles).
--
-- Profile pictures (chat bubbles): what WIDENS is exactly this: a client can now read the current profile picture
-- (profiles.avatar_path and its thumbnail in the avatars bucket) of the other current members of a group they are currently in (my_group_people). Before,
-- a client read only coaches' and community authors' pictures. Nothing else is opened: not their profile rows, not
-- other clients of the workspace, and access ends when either person leaves or is removed from the shared group.
--
-- No new table, bucket or storage. Deploy BEFORE the web and app changes (they call set_group_admin and read 'admin').

set local lock_timeout = '5s';

-- ---------- The admin role ----------

alter table public.group_chat_members drop constraint group_chat_members_role_check;
alter table public.group_chat_members add constraint group_chat_members_role_check check (role in ('client', 'admin'));

-- Removed, left or added back: an ordinary member again.
create function private.group_member_role_reset() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.removed_at is not null or old.removed_at is not null then
    new.role := 'client';
  end if;
  return new;
end;
$$;
revoke execute on function private.group_member_role_reset() from public, anon, authenticated, service_role;
create trigger group_member_role_reset before update on public.group_chat_members
  for each row execute function private.group_member_role_reset();

-- True when the caller is a current admin of this live (not archived) group, outside a paused-client lock.
create function public.is_group_admin(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_group_id = any (public.my_group_ids())
    and exists (select 1 from public.group_chat_members m
                join public.group_chats g on g.id = m.group_id
                where m.group_id = p_group_id and m.user_id = (select auth.uid())
                  and m.removed_at is null and m.role = 'admin' and g.archived_at is null);
$$;

-- The group row, locked, for a coach of its workspace or an admin of the group; 42501 otherwise (nothing leaks).
create function private.group_for_manager(p_group_id uuid) returns public.group_chats
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype;
begin
  select * into v from public.group_chats g where g.id = p_group_id for update;
  if not found or not (public.is_coach_of(v.workspace_id) or public.is_group_admin(v.id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return v;
end;
$$;
revoke execute on function private.group_for_manager(uuid) from public, anon, authenticated, service_role;

-- Coach: make a current client member an admin of this group (p_admin true), or an ordinary member again.
create function public.set_group_admin(p_group_id uuid, p_user_id uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
begin
  update public.group_chat_members m
  set role = case when coalesce(p_admin, false) then 'admin' else 'client' end
  where m.group_id = v.id and m.user_id = p_user_id and m.removed_at is null;
  if not found then
    raise exception 'Only a member of the group can be an admin' using errcode = '22023', hint = 'not_a_member';
  end if;
end;
$$;

-- ---------- What an admin may do ----------

-- Same as 20261214800100_group_chats.sql, for a coach or an admin of the group.
create or replace function public.rename_group_chat(p_group_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_manager(p_group_id);
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_name = '' or char_length(v_name) > 60 then
    raise exception 'Name the group (up to 60 characters)' using errcode = '22023', hint = 'bad_name';
  end if;
  update public.group_chats g set name = v_name where g.id = v.id;
end;
$$;

-- Same as 20261216100000_group_chat_icon.sql, for a coach or an admin of the group. The group keeps its 20 files a day;
-- an admin also has their own 6 a day there (3 pictures and thumbnails), so one admin cannot use up the coach's uploads.
-- Uploads into one group are taken one at a time, so parallel uploads cannot pass the limits together.
create or replace function public.can_upload_group_icon(p_name text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_group uuid;
  v_ws uuid;
begin
  if not private.group_icon_name_ok(p_name) then
    return false;
  end if;
  v_group := split_part(p_name, '/', 2)::uuid;
  select g.workspace_id into v_ws from public.group_chats g
  where g.id = v_group and g.workspace_id::text = split_part(p_name, '/', 1);
  if v_ws is null or not (public.is_coach_of(v_ws) or public.is_group_admin(v_group)) then
    return false;
  end if;
  -- One upload of this group at a time until it commits, so the counts below see each other (volatile: fresh snapshot).
  perform pg_advisory_xact_lock(hashtextextended('group-chat-icons/' || v_group::text, 0));
  if (select count(*) from storage.objects o
      where o.bucket_id = 'group-chat-icons'
        and o.name like left(p_name, 73) || '%'
        and o.created_at > now() - interval '1 day') >= 20
     or (not public.is_coach_of(v_ws)
       and (select count(*) from storage.objects o
            where o.bucket_id = 'group-chat-icons'
              and o.name like left(p_name, 73) || '%'
              and o.owner_id = (select auth.uid())::text
              and o.created_at > now() - interval '1 day') >= 6) then
    raise exception 'Too many icon uploads today. Try again tomorrow.' using errcode = '54000', hint = 'too_many_files';
  end if;
  return true;
end;
$$;

-- Same as 20261216100000_group_chat_icon.sql, for a coach or an admin of the group.
create or replace function public.set_group_chat_icon(p_group_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_manager(p_group_id);
begin
  if p_path is not null then
    if not private.group_icon_name_ok(p_path) or p_path ~ '-thumb\.'
       or split_part(p_path, '/', 1) <> v.workspace_id::text or split_part(p_path, '/', 2) <> v.id::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'group-chat-icons' and o.name = p_path) then
      raise exception 'Upload the icon first' using errcode = '22023', hint = 'bad_icon';
    end if;
  end if;
  update public.group_chats g set icon_path = p_path where g.id = v.id;
end;
$$;

-- Same as 20261214800100_group_chats.sql: a coach removes any message of their workspace. An admin removes a message
-- of their group that they can see, sent by someone else who is or was a client member of the group (never by a coach,
-- current or former). Their own messages follow delete_own_group_message.
create or replace function public.remove_group_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.group_messages gm
    where gm.id = p_id
      and (public.is_coach_of(gm.workspace_id)
        or (public.is_group_admin(gm.group_id)
          and private.can_see_group_message(gm)
          and gm.sender_id <> (select auth.uid())
          and exists (select 1 from public.group_chat_members m
                      where m.group_id = gm.group_id and m.user_id = gm.sender_id)
          and not exists (select 1 from public.workspace_members wm
                          where wm.workspace_id = gm.workspace_id and wm.user_id = gm.sender_id
                            and wm.role in ('owner', 'staff'))))
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.group_remove_message(p_id);
end;
$$;

-- Same as 20261214800100_group_chats.sql, with 'admin' for admins; coaches first, then admins, then by name.
create or replace function public.group_member_profiles(p_group_id uuid)
returns table (user_id uuid, display_name text, avatar_path text, role text)
language sql stable security definer set search_path = '' as $$
  select p.id,
    coalesce(nullif(btrim(p.first_name), ''), nullif(split_part(btrim(coalesce(p.full_name, '')), ' ', 1), ''), ''),
    p.avatar_path, x.role
  from (
    select m.user_id, m.role from public.group_chat_members m
    where m.group_id = p_group_id and m.removed_at is null
    union
    select wm.user_id, 'coach'::text from public.group_chats g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.role in ('owner', 'staff')
    where g.id = p_group_id
  ) x
  join public.profiles p on p.id = x.user_id
  where public.can_read_group(p_group_id)
  order by case x.role when 'coach' then 0 when 'admin' then 1 else 2 end, 2, p.id;
$$;

-- ---------- Sender pictures ----------

-- The current members of the groups the caller is currently in (my_group_ids: not removed, not a paused client).
create function public.my_group_people() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct m.user_id), '{}'::uuid[])
  from public.group_chat_members m
  where m.group_id = any (public.my_group_ids()) and m.removed_at is null;
$$;

-- Their current profile picture files only (profiles.avatar_path and its -thumb file), nothing else in their folder.
create function public.my_group_avatar_files() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(f.name), '{}'::text[])
  from public.profiles p
  cross join lateral (values (p.avatar_path), (regexp_replace(p.avatar_path, '(\.[A-Za-z0-9]+)$', '-thumb\1'))) f(name)
  where p.avatar_path is not null and p.id = any (public.my_group_people());
$$;

create policy avatars_select_group_people on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = any ((select public.my_group_avatar_files())::text[]));

revoke execute on function public.is_group_admin(uuid), public.set_group_admin(uuid, uuid, boolean),
  public.my_group_people(), public.my_group_avatar_files() from public, anon;
grant execute on function public.is_group_admin(uuid), public.set_group_admin(uuid, uuid, boolean),
  public.my_group_people(), public.my_group_avatar_files() to authenticated;
