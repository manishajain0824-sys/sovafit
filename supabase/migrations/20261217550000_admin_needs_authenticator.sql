-- Admin security PR A (audit M3, L1): admin_set_admin only accepts an account that already has exactly one verified
-- authenticator. Body as in 20261128210000_admin_secure_sessions.sql plus that check. Grants are unchanged. Admins added
-- before this are not touched.
create or replace function public.admin_set_admin(p_email text, p_role public.admin_role) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_email text;
  v_previous public.admin_role;
  v_factors integer;
begin
  perform private.admin_require('owner');
  perform private.admin_require_fresh();
  if p_role is null then
    raise exception 'admin: role is required' using errcode = '22023';
  end if;

  select u.id, u.email into v_user, v_email from auth.users u
  where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_user is null then
    raise exception 'admin: no account with that email' using errcode = 'P0002';
  end if;

  -- Without an authenticator, whoever signs in first with the password would set up their own and become this admin.
  select count(*) into v_factors from auth.mfa_factors f
  where f.user_id = v_user and f.factor_type = 'totp' and f.status = 'verified';
  if v_factors = 0 then
    raise exception 'admin: ask them to set up two-step first' using errcode = 'P0001';
  elsif v_factors > 1 then
    raise exception 'admin: that account has more than one authenticator; remove the extra one first' using errcode = 'P0001';
  end if;

  select a.role into v_previous from public.admin_users a where a.user_id = v_user for update;
  insert into public.admin_users (user_id, role, created_by)
  values (v_user, p_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  if v_previous = 'owner' and p_role <> 'owner' then
    perform private.admin_keep_an_owner();
  end if;

  perform private.admin_audit('set_admin', v_user,
    jsonb_build_object('email', v_email, 'role', p_role, 'previous_role', v_previous));
  return v_user;
end;
$$;

-- Two-step set-up for a future admin (owner decision, 16 Dec 2026). A signed-in account that is not an admin sets up its
-- authenticator on the admin site, gets no access, and an owner adds it afterwards. These two functions rate-limit and
-- record that; only the admin site's server (service role) may call them, with the id from the verified session.

-- True when a set-up may start (5 per account per hour); records the start in the audit log.
create function public.admin_two_step_setup_take(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.rate_take('admin_two_step_setup:' || p_user_id::text, interval '1 hour', 5) then
    return false;
  end if;
  insert into public.admin_audit_log (admin_id, action, target_user_id) values (p_user_id, 'start_two_step', p_user_id);
  return true;
end;
$$;

create function public.admin_two_step_setup_done(p_user_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_audit_log (admin_id, action, target_user_id) values (p_user_id, 'set_up_two_step', p_user_id);
$$;

revoke execute on function public.admin_two_step_setup_take(uuid), public.admin_two_step_setup_done(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_two_step_setup_take(uuid), public.admin_two_step_setup_done(uuid) to service_role;
