-- Group chat icon (owner request 15 Dec 2026; plan ~/sovafit-ops/plans/group-chat-stage1.md).
-- A coach can give a group a small picture. Members and coaches of the group read it; only a coach of the group's
-- workspace uploads it. Deploy this migration BEFORE the web and app changes (they read group_chats.icon_path).
--
-- Files live in their own private bucket 'group-chat-icons' (1 MB, WebP or JPEG, same as group-chat-images) at
-- {workspace}/{group}/{uuid}(-thumb).{webp|jpg}. A separate bucket keeps them out of the 90-day photo prune, which
-- deletes group-chat-images files no message uses. Icons are cleaned by group_icon_files_to_prune instead: a file that
-- is no group's current icon (replaced, removed, or its group/workspace deleted) is deleted after 1 day by the same
-- nightly 'group-photo-prune' job. A deleted workspace's icons are also listed by admin_coach_delete_files.
-- Free-tier cost: at most 1 current icon + thumbnail per group (50 live groups per workspace), 1 MB cap per file,
-- 20 uploads a day per group; superseded files are removed within about 2 days.

set local lock_timeout = '5s';

alter table public.group_chats add column icon_path text
  check (icon_path is null or (char_length(icon_path) <= 200 and icon_path !~ '-thumb\.'));

-- ---------- Bucket and storage policies ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-chat-icons', 'group-chat-icons', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

-- {workspace}/{group}/{uuid}(-thumb).{webp|jpg}. False (never an error) for anything else.
create function private.group_icon_name_ok(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$', false);
$$;
revoke execute on function private.group_icon_name_ok(text) from public, anon, authenticated, service_role;

-- Upload: a coach of the group's workspace, into that group's folder, at most 20 files a day per group.
create function public.can_upload_group_icon(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_group uuid;
begin
  if not private.group_icon_name_ok(p_name) then
    return false;
  end if;
  v_group := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from public.group_chats g
                 where g.id = v_group and g.workspace_id::text = split_part(p_name, '/', 1)
                   and public.is_coach_of(g.workspace_id)) then
    return false;
  end if;
  if (select count(*) from storage.objects o
      where o.bucket_id = 'group-chat-icons'
        and o.name like left(p_name, 73) || '%'
        and o.created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many icon uploads today. Try again tomorrow.' using errcode = '54000', hint = 'too_many_files';
  end if;
  return true;
end;
$$;

-- Read: a coach of the workspace or a current member of the group (can_read_group).
create function public.can_read_group_icon(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.group_icon_name_ok(p_name)
    and exists (select 1 from public.group_chats g
                where g.id = split_part(p_name, '/', 2)::uuid and g.workspace_id::text = split_part(p_name, '/', 1))
    and public.can_read_group(split_part(p_name, '/', 2)::uuid);
$$;

-- No update or delete policies: icons are never overwritten (a new icon is a new file); old ones are removed by the
-- nightly prune (service role). The global restrictive coach_two_step policy on storage.objects also applies.
create policy group_chat_icons_select on storage.objects for select to authenticated
  using (bucket_id = 'group-chat-icons' and public.can_read_group_icon(name));
create policy group_chat_icons_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'group-chat-icons' and public.can_upload_group_icon(name));

-- ---------- Set or remove the icon (coach only) ----------

-- p_path = an uploaded icon of this group (not a thumbnail), or null to remove the icon. Whoever the caller is, the
-- file must already exist in this group's folder.
create function public.set_group_chat_icon(p_group_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.group_chats%rowtype := private.group_for_coach(p_group_id);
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
revoke execute on function public.set_group_chat_icon(uuid, text) from public, anon;
grant execute on function public.set_group_chat_icon(uuid, text) to authenticated;

-- ---------- Deletion and prune ----------

-- Same as 20261214800300_group_chat_deletion.sql, with group-chat-icons added.
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos', 'coaching-logos', 'progress-photos',
                        'group-chat-images', 'group-chat-icons')
    and split_part(o.name, '/', 1) = p_workspace_id::text
  union
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id = 'exercise-images'
    and split_part(o.name, '/', 1) = 'custom'
    and split_part(o.name, '/', 2) = p_workspace_id::text
  union
  select f.bucket_id, f.name
  from unnest(coalesce(p_user_ids, '{}')) as u(id)
  cross join lateral public.storage_objects_for_user(u.id) f
  order by 1, 2;
$$;
revoke execute on function public.admin_coach_delete_files(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_coach_delete_files(uuid, uuid[]) to service_role;

-- Up to p_limit icon files to delete, oldest first: files (and thumbnails) that are no group's current icon after
-- 1 day (replaced or removed icons, uploads never saved, groups that no longer exist). Service role only.
create function public.group_icon_files_to_prune(p_limit integer default 100) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  cross join lateral (select regexp_replace(o.name, '-thumb\.(webp|jpg)$', '.\1') as main) f
  where o.bucket_id = 'group-chat-icons'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.group_chats g where g.icon_path = f.main)
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
$$;
revoke execute on function public.group_icon_files_to_prune(integer) from public, anon, authenticated;
grant execute on function public.group_icon_files_to_prune(integer) to service_role;
