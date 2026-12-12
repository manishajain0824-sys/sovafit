-- Coach website: a small "Notifications off" tag on the client page.
--
-- push_devices and notification_prefs are readable only by their own user (RLS), so a coach cannot read a client's push
-- state directly. This adds one narrow read: a coach asks about one client of a workspace they coach and gets back a
-- single boolean, nothing else (no tokens, no per-type choices, no platform).
--
-- Authorisation: the caller must be owner/staff of p_workspace through public.is_coach_of (which also requires the
-- coach's two-step sign-in session), and p_client must be a current client member of that workspace. Anything else
-- returns null: no error text that would tell a stranger whether the user exists.
-- The meaning of "on" is the admin console's: a device is registered and not every notification type is switched off
-- (private.admin_notifications_on).
-- Deploy order: this migration first, then the web change that calls it.

create function public.client_notifications_on(p_workspace uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_coach_of(p_workspace) and exists (
      select 1 from public.workspace_members m
      where m.workspace_id = p_workspace and m.user_id = p_client and m.role = 'client'
    ) then private.admin_notifications_on(p_client)
    else null
  end;
$$;
revoke execute on function public.client_notifications_on(uuid, uuid) from public, anon;
grant execute on function public.client_notifications_on(uuid, uuid) to authenticated;
