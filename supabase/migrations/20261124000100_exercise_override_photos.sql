-- A coach's own pictures for a built-in exercise (boards EX1/EX2, PO approved 2026-11-24).
--
-- A coach can replace CalTracker's illustrations of a built-in exercise with up to 2 photos of their own (the start
-- position and an optional end position). They are stored on the workspace's existing exercise override (the row that
-- holds the pinned YouTube video and coaching notes), so they show only inside that workspace: the coach website's
-- library, builder and exercise page, and the client app. Other workspaces keep seeing the illustrations.
--
-- Files: a new PRIVATE bucket, exercise-override-photos, so reads are checked too (the exercise-images bucket is public:
-- anyone holding a link could open a file there). Each picture is two files, made on the device (at most 1600 px on the
-- long edge, plus a small thumbnail for lists), always in the same format:
--   {workspace id}/{exercise id}/{picture id}.webp|jpg and {...}/{picture id}-thumb.webp|jpg
-- Any member of the workspace (its coaches and current clients) reads; only its coaches upload and delete, and only
-- for a built-in exercise. Apps show them through short-lived signed links.
--
-- Two-step: exercise_overrides already has the RESTRICTIVE coach_two_step policy (20261121010000), and the storage one
-- covers this bucket through its default branch (the path starts with the workspace id). Deleting a workspace removes
-- its files (admin_coach_delete_files below); deleting an account removes the files that account uploaded
-- (storage_objects_for_user lists objects by owner).

-- ---------- The override row ----------

alter table public.exercise_overrides
  add column start_photo_path text,
  add column start_thumb_path text,
  add column end_photo_path text,
  add column end_thumb_path text;

-- A photo always has its thumbnail; an end photo needs a start photo; every path is this row's own folder, and the
-- thumbnail is the photo's name with -thumb (same format).
alter table public.exercise_overrides
  add constraint exercise_overrides_start_pair check ((start_photo_path is null) = (start_thumb_path is null)),
  add constraint exercise_overrides_end_pair check ((end_photo_path is null) = (end_thumb_path is null)),
  add constraint exercise_overrides_end_needs_start check (end_photo_path is null or start_photo_path is not null),
  add constraint exercise_overrides_start_path check (start_photo_path is null or (
    start_photo_path ~ ('^' || workspace_id::text || '/' || exercise_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$')
    and start_thumb_path = regexp_replace(start_photo_path, '\.(webp|jpg)$', '-thumb.\1'))),
  add constraint exercise_overrides_end_path check (end_photo_path is null or (
    end_photo_path ~ ('^' || workspace_id::text || '/' || exercise_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$')
    and end_thumb_path = regexp_replace(end_photo_path, '\.(webp|jpg)$', '-thumb.\1')
    and end_photo_path <> start_photo_path));

-- Pictures go on built-in exercises only (a custom exercise has its own photos on the exercise itself). Security
-- invoker: built-ins are readable by every signed-in user.
create function public.exercise_override_photos_builtin_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.start_photo_path is not null and not exists (
    select 1 from public.exercises e where e.id = new.exercise_id and e.source = 'builtin'
  ) then
    raise exception 'pictures can replace a built-in exercise''s only' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.exercise_override_photos_builtin_only() from public, anon;

create trigger exercise_overrides_photos_builtin_only
  before insert or update of start_photo_path, end_photo_path on public.exercise_overrides
  for each row execute function public.exercise_override_photos_builtin_only();

grant insert (start_photo_path, start_thumb_path, end_photo_path, end_thumb_path)
  on public.exercise_overrides to authenticated;
grant update (start_photo_path, start_thumb_path, end_photo_path, end_thumb_path)
  on public.exercise_overrides to authenticated;

comment on column public.exercise_overrides.start_photo_path is
  'The coach''s own start picture (exercise-override-photos bucket, {workspace}/{exercise}/{id}.webp|jpg); built-ins only.';
comment on column public.exercise_overrides.end_photo_path is
  'The coach''s own end picture (optional, needs a start picture).';

-- ---------- Storage ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-override-photos', 'exercise-override-photos', false, 5242880, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/webp', 'image/jpeg'];

-- {workspace}/{built-in exercise}/{picture id}(-thumb).webp|jpg. Read: a member of the workspace. Upload: a coach of
-- the workspace, for a built-in exercise. Delete: a coach of the workspace. False for anything malformed (the case keeps
-- the uuid casts behind the shape check). Security invoker: is_member_of / is_coach_of are the definer parts, and
-- is_coach_of already requires two-step.
create function public.can_access_exercise_override_photo(p_name text, p_action text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.(webp|jpg)$'
    then case p_action
      when 'read' then public.is_member_of(split_part(p_name, '/', 1)::uuid)
      when 'upload' then public.is_coach_of(split_part(p_name, '/', 1)::uuid) and exists (
        select 1 from public.exercises e where e.id = split_part(p_name, '/', 2)::uuid and e.source = 'builtin')
      when 'delete' then public.is_coach_of(split_part(p_name, '/', 1)::uuid)
      else false end
    else false
  end;
$$;
revoke execute on function public.can_access_exercise_override_photo(text, text) from public, anon;
grant execute on function public.can_access_exercise_override_photo(text, text) to authenticated, service_role;

create policy exercise_override_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'exercise-override-photos' and public.can_access_exercise_override_photo(name, 'read'));
create policy exercise_override_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exercise-override-photos' and public.can_access_exercise_override_photo(name, 'upload'));
create policy exercise_override_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exercise-override-photos' and public.can_access_exercise_override_photo(name, 'delete'));

-- ---------- Deleting a workspace ----------

-- Same as 20261121002100_exercise_images_cleanup.sql, with exercise-override-photos ({workspace}/...) added.
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos')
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
comment on function public.admin_coach_delete_files(uuid, uuid[]) is
  'Files to remove before deleting a workspace: its folder ({workspace}/...) in the buckets holding workspace files '
  '(including the coach''s own pictures of built-in exercises), its own exercise photos '
  '(exercise-images/custom/{workspace}/...), and every file of the accounts being deleted.';
revoke execute on function public.admin_coach_delete_files(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_coach_delete_files(uuid, uuid[]) to service_role;
