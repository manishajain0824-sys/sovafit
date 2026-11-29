-- Security review 2026-11-28, L3: the app no longer joins a coach on its own when it opens. It names the coach and
-- asks first ("Join <business>?"), and only then calls claim_invites(). This is claim_invites()'s read-only twin:
-- the invite it would accept for the signed-in user, without accepting it. Same rules: a confirmed email, an open
-- unexpired invite for that email, the most recently sent first, and nothing for someone who already is a coach or
-- a client somewhere (claim_invites() never moves them).
create function public.my_pending_invite()
returns table (workspace_id uuid, workspace_name text)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name
  from auth.users u
  join public.client_invites i on i.email = lower(trim(u.email))
  join public.workspaces w on w.id = i.workspace_id
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and i.accepted_at is null
    and i.expires_at > now()
    and not exists (
      select 1 from public.workspace_members m
      where m.user_id = u.id and m.role in ('owner', 'staff', 'client')
    )
  order by i.sent_at desc, i.id
  limit 1;
$$;

revoke execute on function public.my_pending_invite() from public, anon, authenticated;
grant execute on function public.my_pending_invite() to authenticated;
