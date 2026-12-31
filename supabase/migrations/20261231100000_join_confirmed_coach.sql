-- "Join <business>?" while signed in: joins the coach the client said yes to. The app names it by what the screen was
-- drawn from: the invite link's token (invite screen) or the coach my_pending_invite() returned (Home). Exactly one of
-- the two; no other invite is ever used instead. All checks, locks and the join itself are accept_invite_for()'s, always
-- for the caller. claim_invites() stays as it is for app versions already installed.
--
-- outcome: accept_invite_for()'s answers (ok | not_found | used | expired | email_unconfirmed | email_mismatch |
-- coach_account | other_coach). workspace_id and workspace_name only with 'ok'. Already a client of that coach is 'ok',
-- so a retry after a lost answer says joined.
-- Test: supabase/tests/join_confirmed_coach.test.sql. Additive; deploy before the app update that calls it.
create function public.join_confirmed_coach(p_token text default null, p_workspace_id uuid default null)
returns table (outcome text, workspace_id uuid, workspace_name text)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite uuid;
  v_ws uuid;
  v_outcome text;
begin
  if v_uid is null or num_nonnulls(p_token, p_workspace_id) <> 1 then
    return query select 'not_found'::text, null::uuid, null::text;
    return;
  end if;

  if p_token is not null then
    select i.id, i.workspace_id into v_invite, v_ws
    from public.client_invites i
    where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  else
    -- That coach's invite to the caller's own email: the open one if there is one, else the latest (says why not).
    select i.id, i.workspace_id into v_invite, v_ws
    from auth.users u
    join public.client_invites i on i.email = lower(trim(u.email))
    where u.id = v_uid and i.workspace_id = p_workspace_id
    order by (i.accepted_at is null and i.expires_at > now()) desc, i.sent_at desc, i.id
    limit 1;
  end if;

  v_outcome := public.accept_invite_for(v_invite, v_uid);

  if v_outcome = 'used' and exists (
    select 1 from public.workspace_members m
    where m.user_id = v_uid and m.workspace_id = v_ws and m.role = 'client'
  ) then
    v_outcome := 'ok';
  end if;

  if v_outcome = 'ok' then
    return query select v_outcome, w.id, w.name from public.workspaces w where w.id = v_ws;
  else
    return query select v_outcome, null::uuid, null::text;
  end if;
end;
$$;

revoke execute on function public.join_confirmed_coach(text, uuid) from public, anon, authenticated;
grant execute on function public.join_confirmed_coach(text, uuid) to authenticated;
