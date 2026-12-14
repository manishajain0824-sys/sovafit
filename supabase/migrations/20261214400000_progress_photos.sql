-- Progress photos, PR1 of the feature: the database (product owner moved them into Version 1 on 2026-12-14).
--
--   progress_photo_consents  one row per (workspace, client) while the client has opted in. Opting in is explicit
--                            (give_progress_photo_consent); revoking (revoke_progress_photo_consent) deletes the row,
--                            which deletes every photo row with it, and returns the files for the app to remove.
--   progress_photos          one row per photo: angle (front | side | back) on a checkpoint day (taken_on), the full
--                            photo and its thumbnail in the private progress-photos bucket, their sizes (read from
--                            Storage, not trusted from the phone) and the consent time it was taken under.
--   progress-photos bucket   private, 1 MB a file, WebP or JPEG. {workspace}/{client}/{photo id}.{webp|jpg} and
--                            {photo id}-thumb.{ext}. Nothing is public: the app shows them through short-lived signed
--                            URLs (createSignedUrl needs the select policy below).
--
-- Who can do what:
--   the client          opts in / out, uploads into their own folder (only while opted in and a current client),
--                       adds and deletes their own photos through the functions, reads their own photos and files.
--   the client's coach  (owner or staff of the workspace, with two-step) reads the photos and their files, and sees
--                       whether the client opted in. Never writes or deletes.
--   everyone else       nothing: no other client, no other workspace's coach, no anon, no community, no view or
--                       analytics, no Realtime.
--   paused client       (billing lock on) reads nothing and gets client_paused (PT429) on upload, add or opt-in, like
--                       the rest of their record. Revoking and deleting stay open to them: they only remove data.
--   removed client      their consent and photo rows go with the membership (cascade); the stray files are no longer
--                       readable by the coach (coach reads need a photo row) and are listed for removal at account
--                       or workspace deletion (storage_objects_for_user, admin_coach_delete_files).
--
-- Cap: at most 24 checkpoint days per client, one photo per angle per day (so at most 72 photos). A 25th day is
-- refused (photo_cap); the client deletes an old checkpoint first. Nothing is ever deleted automatically.

set local lock_timeout = '5s';

-- ---------- Tables ----------

create table public.progress_photo_consents (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  consented_at timestamptz not null default now(),
  primary key (workspace_id, client_id),
  constraint progress_photo_consents_member_fk foreign key (workspace_id, client_id)
    references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index progress_photo_consents_client_idx on public.progress_photo_consents (client_id);

create table public.progress_photos (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  angle text not null check (angle in ('front', 'side', 'back')),
  taken_at timestamptz not null,
  taken_on date not null,
  photo_path text not null unique,
  thumb_path text not null unique,
  photo_bytes integer not null check (photo_bytes between 1 and 1048576),
  thumb_bytes integer not null check (thumb_bytes between 1 and 153600),
  consented_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint progress_photos_consent_fk foreign key (workspace_id, client_id)
    references public.progress_photo_consents (workspace_id, client_id) on delete cascade,
  constraint progress_photos_one_per_angle unique (workspace_id, client_id, taken_on, angle),
  check (taken_on between (taken_at at time zone 'utc')::date - 1 and (taken_at at time zone 'utc')::date + 1),
  check (photo_path ~ ('^' || workspace_id || '/' || client_id || '/' || id || '\.(webp|jpg)$')),
  check (thumb_path = regexp_replace(photo_path, '\.(webp|jpg)$', '-thumb.\1'))
);
create index progress_photos_client_idx on public.progress_photos (client_id, taken_on);

-- ---------- Grants and RLS: read only for signed-in users ----------

revoke all on table public.progress_photo_consents, public.progress_photos from public, anon, authenticated;
grant select on public.progress_photo_consents, public.progress_photos to authenticated;
grant select, insert, update, delete on public.progress_photo_consents, public.progress_photos to service_role;

alter table public.progress_photo_consents enable row level security;
alter table public.progress_photos enable row level security;

create policy progress_photo_consents_select on public.progress_photo_consents for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.progress_photo_consents as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

create policy progress_photos_select on public.progress_photos for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.progress_photos as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- ---------- Bucket and storage policies ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('progress-photos', 'progress-photos', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

-- {workspace}/{client}/{uuid}(-thumb).(webp|jpg). False (never an error) for anything malformed.
create function private.progress_photo_name_ok(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$', false);
$$;
revoke execute on function private.progress_photo_name_ok(text) from public, anon, authenticated, service_role;

-- At most 160 files in one client's folder (72 photos x 2 files, plus room for uploads not yet added or removed), so
-- uploads that never become a photo can't fill the free storage. Raises too_many_files (54000) when full.
create function private.progress_photo_folder_room(p_folder text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select count(*) from storage.objects o
      where o.bucket_id = 'progress-photos' and left(o.name, length(p_folder)) = p_folder) >= 160 then
    raise exception 'Too many photo files. Delete some old photos first.' using errcode = '54000',
      hint = 'too_many_files';
  end if;
  return true;
end;
$$;
revoke execute on function private.progress_photo_folder_room(text) from public, anon, authenticated, service_role;

-- Upload: into the caller's own folder, while a current client of that workspace (client_paused when locked) who has
-- opted in, and the folder has room.
create function public.can_upload_progress_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when private.progress_photo_name_ok(p_name) and split_part(p_name, '/', 2) = (select auth.uid())::text then
      public.is_client_in(split_part(p_name, '/', 1)::uuid, (select auth.uid()))
      and exists (select 1 from public.progress_photo_consents c
                  where c.workspace_id = split_part(p_name, '/', 1)::uuid and c.client_id = (select auth.uid()))
      and private.progress_photo_folder_room(split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/')
    else false
  end;
$$;

-- Read: the client, their own folder while a current (not locked-out) client, and always their own files that no
-- photo row uses any more (Storage deletes need read too: a paused or removed client who opts out can still remove
-- them); the coach, only files that belong to a photo row of their workspace (so stray uploads and the files of
-- removed clients stay hidden).
create function public.can_read_progress_photo_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when private.progress_photo_name_ok(p_name) then
      (split_part(p_name, '/', 2) = (select auth.uid())::text
        and (split_part(p_name, '/', 1)::uuid = any ((select public.my_client_workspaces())::uuid[])
          or not exists (select 1 from public.progress_photos p where p.photo_path = p_name or p.thumb_path = p_name)))
      or exists (select 1 from public.progress_photos p
                 where (p.photo_path = p_name or p.thumb_path = p_name)
                   and p.workspace_id = any ((select public.my_coach_workspaces())::uuid[]))
    else false
  end;
$$;

-- Delete: the client, files in their own folder that no photo row uses any more (delete the photo first). Open to a
-- paused or removed client too: it only removes their own data.
create function public.can_delete_progress_photo_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when private.progress_photo_name_ok(p_name) and split_part(p_name, '/', 2) = (select auth.uid())::text then
      not exists (select 1 from public.progress_photos p where p.photo_path = p_name or p.thumb_path = p_name)
    else false
  end;
$$;

revoke execute on function public.can_upload_progress_photo(text), public.can_read_progress_photo_file(text),
  public.can_delete_progress_photo_file(text) from public, anon;
grant execute on function public.can_upload_progress_photo(text), public.can_read_progress_photo_file(text),
  public.can_delete_progress_photo_file(text) to authenticated, service_role;

-- No update policy: files are never overwritten (each photo has its own id). The global restrictive coach_two_step
-- policy on storage.objects (20261121010000) also applies: the folder starts with the workspace id.
create policy progress_photos_files_select on storage.objects for select to authenticated
  using (bucket_id = 'progress-photos' and public.can_read_progress_photo_file(name));
create policy progress_photos_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'progress-photos' and public.can_upload_progress_photo(name));
create policy progress_photos_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'progress-photos' and public.can_delete_progress_photo_file(name));

-- ---------- Functions (the only way signed-in users write) ----------

-- The caller opts in for their workspace. Returns the consent time (unchanged if already opted in).
create function public.give_progress_photo_consent(p_workspace_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
begin
  if v_uid is null or p_workspace_id is null or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'Only a client can turn on progress photos.' using errcode = '42501';
  end if;
  insert into public.progress_photo_consents (workspace_id, client_id) values (p_workspace_id, v_uid)
  on conflict (workspace_id, client_id) do nothing;
  select c.consented_at into v_at from public.progress_photo_consents c
  where c.workspace_id = p_workspace_id and c.client_id = v_uid;
  return v_at;
end;
$$;

-- The caller opts out: every photo row goes (cascade). Returns the files for the app to remove from Storage (the
-- coach can't read them from now on, since coach reads need a photo row). Open to a paused or removed client.
create function public.revoke_progress_photo_consent(p_workspace_id uuid) returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_workspace_id is null or public.is_coach_of(p_workspace_id)
     or not exists (select 1 from public.workspace_members m
                    where m.workspace_id = p_workspace_id and m.user_id = v_uid and m.role = 'client')
       and not exists (select 1 from public.progress_photo_consents c
                       where c.workspace_id = p_workspace_id and c.client_id = v_uid) then
    raise exception 'Only the client can turn off their progress photos.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('progress_photos:' || v_uid::text, 0));
  return query
    select x.path from public.progress_photos p
    cross join lateral (values (p.photo_path), (p.thumb_path)) as x(path)
    where p.workspace_id = p_workspace_id and p.client_id = v_uid;
  delete from public.progress_photo_consents c where c.workspace_id = p_workspace_id and c.client_id = v_uid;
end;
$$;

-- Adds one photo after the app uploaded {workspace}/{caller}/{p_id}.{ext} and its -thumb. Sizes come from Storage.
create function public.add_progress_photo(
  p_workspace_id uuid, p_id uuid, p_angle text, p_taken_at timestamptz, p_taken_on date, p_ext text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_consent timestamptz;
  v_photo text;
  v_thumb text;
  v_photo_bytes bigint;
  v_thumb_bytes bigint;
begin
  if v_uid is null or p_workspace_id is null or p_id is null
     or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'Only the client can add their progress photos.' using errcode = '42501';
  end if;
  select c.consented_at into v_consent from public.progress_photo_consents c
  where c.workspace_id = p_workspace_id and c.client_id = v_uid;
  if not found then
    raise exception 'Turn on progress photos first.' using errcode = '42501', hint = 'no_consent';
  end if;
  if p_angle is null or p_angle not in ('front', 'side', 'back') then
    raise exception 'Pick front, side or back.' using errcode = '22023', hint = 'bad_angle';
  end if;
  if p_ext is null or p_ext not in ('webp', 'jpg') then
    raise exception 'The photo must be WebP or JPEG.' using errcode = '22023', hint = 'bad_ext';
  end if;
  if p_taken_at is null or p_taken_on is null or p_taken_at > now() + interval '1 day'
     or p_taken_at < timestamptz '2000-01-01'
     or p_taken_on not between (p_taken_at at time zone 'utc')::date - 1 and (p_taken_at at time zone 'utc')::date + 1 then
    raise exception 'That date is not valid.' using errcode = '22023', hint = 'bad_date';
  end if;

  v_photo := p_workspace_id || '/' || v_uid || '/' || p_id || '.' || p_ext;
  v_thumb := p_workspace_id || '/' || v_uid || '/' || p_id || '-thumb.' || p_ext;
  select (o.metadata ->> 'size')::bigint into v_photo_bytes from storage.objects o
  where o.bucket_id = 'progress-photos' and o.name = v_photo;
  select (o.metadata ->> 'size')::bigint into v_thumb_bytes from storage.objects o
  where o.bucket_id = 'progress-photos' and o.name = v_thumb;
  if v_photo_bytes is null or v_thumb_bytes is null then
    raise exception 'Upload the photo first.' using errcode = '22023', hint = 'no_file';
  end if;
  if v_photo_bytes > 1048576 or v_thumb_bytes > 153600 or v_photo_bytes < 1 or v_thumb_bytes < 1 then
    raise exception 'That photo is too big.' using errcode = '22023', hint = 'too_big';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('progress_photos:' || v_uid::text, 0));
  if exists (select 1 from public.progress_photos p where p.workspace_id = p_workspace_id and p.client_id = v_uid
             and p.taken_on = p_taken_on and p.angle = p_angle) then
    raise exception 'There is already a % photo for that day. Delete it first.', p_angle
      using errcode = '23505', hint = 'angle_taken';
  end if;
  if not exists (select 1 from public.progress_photos p where p.workspace_id = p_workspace_id and p.client_id = v_uid
                 and p.taken_on = p_taken_on)
     and (select count(distinct p.taken_on) from public.progress_photos p
          where p.workspace_id = p_workspace_id and p.client_id = v_uid) >= 24 then
    raise exception 'You can keep 24 check-ins. Delete an old one first.' using errcode = '54000', hint = 'photo_cap';
  end if;

  insert into public.progress_photos (id, workspace_id, client_id, angle, taken_at, taken_on, photo_path, thumb_path,
    photo_bytes, thumb_bytes, consented_at)
  values (p_id, p_workspace_id, v_uid, p_angle, p_taken_at, p_taken_on, v_photo, v_thumb,
    v_photo_bytes, v_thumb_bytes, v_consent);
  return p_id;
end;
$$;

-- The caller deletes one of their photos. Returns its two files for the app to remove from Storage.
create function public.delete_progress_photo(p_id uuid) returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.progress_photos%rowtype;
begin
  delete from public.progress_photos p where p.id = p_id and p.client_id = v_uid and v_uid is not null
  returning * into v_row;
  if not found then
    raise exception 'Photo not found.' using errcode = '42501';
  end if;
  return next v_row.photo_path;
  return next v_row.thumb_path;
end;
$$;

revoke execute on function public.give_progress_photo_consent(uuid), public.revoke_progress_photo_consent(uuid),
  public.add_progress_photo(uuid, uuid, text, timestamptz, date, text), public.delete_progress_photo(uuid)
  from public, anon;
grant execute on function public.give_progress_photo_consent(uuid), public.revoke_progress_photo_consent(uuid),
  public.add_progress_photo(uuid, uuid, text, timestamptz, date, text), public.delete_progress_photo(uuid)
  to authenticated, service_role;

-- ---------- Deletion: the account and the workspace ----------

-- Same as 20261110000100_deletion_ready.sql, with progress-photos ({workspace}/{client}/...) added.
create or replace function public.storage_objects_for_user(p_user uuid) returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where (o.bucket_id = 'avatars' and split_part(o.name, '/', 1) = p_user::text)
     or (o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'progress-photos')
         and split_part(o.name, '/', 2) = p_user::text)
     or (o.bucket_id = 'message-images'
         and split_part(o.name, '/', 2) in (select c.id::text from public.conversations c where c.client_id = p_user))
     or o.owner_id = p_user::text
     or o.owner = p_user
  order by o.bucket_id, o.name;
$$;
revoke execute on function public.storage_objects_for_user(uuid) from public, anon, authenticated;
grant execute on function public.storage_objects_for_user(uuid) to service_role;

-- Same as 20261210200000_coaching_plans.sql, with progress-photos added.
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos', 'coaching-logos', 'progress-photos')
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
