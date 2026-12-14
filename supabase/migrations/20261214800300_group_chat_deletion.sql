-- Group chat stage 1, part 4: account and workspace deletion, and the 90-day photo prune (plan
-- ~/sovafit-ops/plans/group-chat-stage1.md §2; owner decision 8).
--
-- Deletion: every new row about a person goes with their account through foreign keys (supabase/tests/
-- deletion_ready.test.sql keeps the reviewed list). Their group photos are listed for removal by
-- storage_objects_for_user ({workspace}/{group}/{sender}/...), and a deleted workspace's by admin_coach_delete_files.
-- Group pushes hold no person ids or text, so erase_account_leftovers needs no change.
--
-- Prune: photos in group chats are kept for 90 days, then removed; the text stays. Daily at 03:35 UTC,
-- private.group_photo_expire() clears image_paths of messages older than 90 days (the apps show "Photo expired") and
-- the files become unreadable at once (can_read_group_image needs a live message). At 03:40 UTC push_dispatch asks the
-- send-push Edge Function (job 'group-photo-prune') to delete the old files through the Storage API, using
-- group_photo_files_to_prune (service role only). No new secret, function or paid service.

set local lock_timeout = '5s';

-- ---------- Deletion ----------

-- Same as 20261214400000_progress_photos.sql, with group-chat-images ({workspace}/{group}/{sender}/...) added.
create or replace function public.storage_objects_for_user(p_user uuid) returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where (o.bucket_id = 'avatars' and split_part(o.name, '/', 1) = p_user::text)
     or (o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'progress-photos')
         and split_part(o.name, '/', 2) = p_user::text)
     or (o.bucket_id = 'message-images'
         and split_part(o.name, '/', 2) in (select c.id::text from public.conversations c where c.client_id = p_user))
     or (o.bucket_id = 'group-chat-images' and split_part(o.name, '/', 3) = p_user::text)
     or o.owner_id = p_user::text
     or o.owner = p_user
  order by o.bucket_id, o.name;
$$;
revoke execute on function public.storage_objects_for_user(uuid) from public, anon, authenticated;
grant execute on function public.storage_objects_for_user(uuid) to service_role;

-- Same as 20261214400000_progress_photos.sql, with group-chat-images added.
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos', 'coaching-logos', 'progress-photos',
                        'group-chat-images')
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

-- ---------- 90-day photo prune ----------

-- Messages older than 90 days (by when the message was sent, not the upload) lose their photos (text stays); the files
-- go to the trash for the prune that runs 5 minutes later. Trash names whose files are gone are forgotten. Returns how
-- many messages changed.
create function private.group_photo_expire() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  delete from private.group_photo_trash t
  where not exists (select 1 from storage.objects o
                    where o.bucket_id = 'group-chat-images'
                      and o.name in (t.name, regexp_replace(t.name, '\.(webp|jpg)$', '-thumb.\1')));
  insert into private.group_photo_trash (name)
  select unnest(gm.image_paths) from public.group_messages gm
  where gm.created_at < now() - interval '90 days' and cardinality(gm.image_paths) > 0
  on conflict (name) do nothing;
  update public.group_messages gm
  set image_paths = '{}', images_expired_at = now()
  where gm.created_at < now() - interval '90 days' and cardinality(gm.image_paths) > 0;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function private.group_photo_expire() from public, anon, authenticated, service_role;

-- Up to p_limit group photo files to delete, oldest first, for send-push to remove through the Storage API: files in
-- the trash (removed or expired messages), and uploads that no message uses after 7 days (a send that never
-- happened; the week covers an offline phone retrying). A file a message still uses is never listed, however old
-- the upload: its message's date decides (group_photo_expire). Service role only.
create function public.group_photo_files_to_prune(p_limit integer default 100) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  cross join lateral (select regexp_replace(o.name, '-thumb\.(webp|jpg)$', '.\1') as main) f
  where o.bucket_id = 'group-chat-images'
    and (exists (select 1 from private.group_photo_trash t where t.name = f.main)
      or (o.created_at < now() - interval '7 days'
        and not exists (select 1 from public.group_messages gm where gm.image_paths @> array[f.main])))
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
$$;
revoke execute on function public.group_photo_files_to_prune(integer) from public, anon, authenticated;
grant execute on function public.group_photo_files_to_prune(integer) to service_role;

-- Same as 20261109000300_push_sender.sql, with the 'group-photo-prune' job added.
create or replace function public.push_dispatch(p_job text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if p_job is null or p_job not in ('send', 'reminders', 'group-photo-prune') then
    raise exception 'push_dispatch: unknown job %', coalesce(p_job, '(null)') using errcode = '22023';
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'send_push_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'send_push_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise exception 'push_dispatch: create the Vault secrets send_push_url and send_push_secret '
      '(docs/runbooks/staging.md)' using errcode = '55000';
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('job', p_job),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 55000
  );
end;
$$;
revoke execute on function public.push_dispatch(text) from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the jobs.
select cron.unschedule(jobid) from cron.job where jobname in ('group-photo-expire', 'group-photo-prune');
select cron.schedule('group-photo-expire', '35 3 * * *', 'select private.group_photo_expire()');
select cron.schedule('group-photo-prune', '40 3 * * *', 'select public.push_dispatch(''group-photo-prune'')');
