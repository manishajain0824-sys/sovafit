-- Coach billing step 4: two must-fix items from the independent review of #72 (step4-must-do.md), before
-- billing_enforced / billing_lock_min_build is ever switched on. Nothing changes while billing is off.
--
-- 1. public.move_invite_email(): "Change email" on a pending invite at the plan's client limit. The web used to delete
--    the old invite to free its seat and then send again, so a failed send lost the invite and its plan. Now the open
--    invite itself moves to the new address: same row (so its seat, plan, forms and in-person assessments stay with
--    it), the old link killed (the token proves the address it was mailed to, so it must never accept for the new
--    one), and sent_at backdated past send-invite's resend cooldown so the send that follows rotates the token and
--    emails the new address without needing a seat. If that send fails, the invite is still there, on the new address,
--    and Resend works. Seats can never go over the limit: no seat is taken or freed.
-- 2. A paused client's DELETE was hidden by RLS (0 rows, no error), so billing_client_lock_guard never fired and the
--    phone took a queued delete as done. A statement-level BEFORE DELETE trigger with that same guard, on every table
--    that has it, now refuses it with the same PT429 client_paused (hint client_paused), under the same switch
--    (private.client_lock_on: billing_enforced AND ios_min_build >= billing_lock_min_build).

set lock_timeout = '5s';

-- 1 -------------------------------------------------------------------------------------------------------------------

-- Raises 42501 unless the caller coaches the invite's workspace, 55000 once it was accepted, 22023 for a blank email or
-- the same one, 23505 when the workspace already has an unaccepted invite for the new email.
create function public.move_invite_email(p_invite_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv public.client_invites%rowtype;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_sent timestamptz := now() - interval '1 day';
begin
  select * into inv from public.client_invites i where i.id = p_invite_id for update;
  if not found or not public.is_coach_of(inv.workspace_id) then
    raise exception 'Only a coach of this workspace can change its invites' using errcode = '42501';
  end if;
  if inv.accepted_at is not null then
    raise exception 'This invite was already accepted' using errcode = '55000';
  end if;
  if v_email = '' or position('@' in v_email) = 0 or v_email = inv.email::text then
    raise exception 'Enter a different email' using errcode = '22023';
  end if;
  update public.client_invites
  set email = v_email,
      -- Nobody holds a token for this hash (not even hex): the old link stops working at once.
      token_hash = 'moved:' || gen_random_uuid()::text,
      sent_at = v_sent,
      -- Kept as it was (an open invite keeps its seat), within the expiry window of the backdated sent_at.
      expires_at = greatest(least(inv.expires_at, v_sent + interval '14 days'), v_sent + interval '1 second')
  where id = p_invite_id;
end;
$$;
revoke execute on function public.move_invite_email(uuid, text) from public, anon;
grant execute on function public.move_invite_email(uuid, text) to authenticated;

-- 2 -------------------------------------------------------------------------------------------------------------------

-- The same guard (private.billing_client_lock_guard: same switch, same exceptions for the service role and system
-- writes, same PT429 client_paused with hint client_paused), also once per DELETE statement. A statement trigger fires
-- even when RLS leaves no row to delete, which is exactly the paused client's case (the row-level trigger never runs).
-- Coaches are never paused clients; a cascade started by a coach (or the service role) passes as before.
do $$
declare
  t text;
begin
  for t in
    select c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where g.tgname = 'billing_client_lock' and not g.tgisinternal and n.nspname = 'public'
    order by 1
  loop
    execute format('create trigger billing_client_lock_delete before delete on public.%I
      for each statement execute function private.billing_client_lock_guard()', t);
  end loop;
end;
$$;
