-- The paused screen offers a paused client "turn off and delete my photos". A paused client reads no rows through RLS
-- (my_client_workspaces() excludes locked workspaces), so this answers just that one question for the caller's own rows:
-- is the client opted in, or do they still have photos, in this workspace? Own rows only (auth.uid()), no other data.
set local lock_timeout = '5s';

create function public.has_progress_photos(p_workspace_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.progress_photo_consents c
                 where c.workspace_id = p_workspace_id and c.client_id = (select auth.uid()))
      or exists (select 1 from public.progress_photos p
                 where p.workspace_id = p_workspace_id and p.client_id = (select auth.uid()));
$$;

revoke execute on function public.has_progress_photos(uuid) from public, anon;
grant execute on function public.has_progress_photos(uuid) to authenticated, service_role;
