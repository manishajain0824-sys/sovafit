-- Audit hardening (14 Dec 2026 audits: 01-db-rls L1, L2, L6; 07-free-tier-costs cheap fix 2). Additive; no data
-- changes beyond trimming push devices over the new cap. Test: supabase/tests/audit_hardening.test.sql.

-- 1. shares_workspace_with (L6) ---------------------------------------------------------------------------------------
-- Left over since 20261121005000_client_roster_privacy.sql replaced both policies that used it. Still callable, it told
-- a client whether a known user shares their coach (the roster question that migration closed). No policy, function or
-- app code uses it, so nobody but the owner may call it. Kept (not dropped) so the generated types stay unchanged.
revoke execute on function public.shares_workspace_with(uuid) from public, anon, authenticated;

-- 2. Invite preview (L1) ----------------------------------------------------------------------------------------------
-- Same signature and grants. Workspace name, email and names come back only while the invite is valid: an old link
-- (accepted or expired) forwarded or leaked shows its status and nothing else. The invite page and the app already
-- show only a status message for those.
create or replace function public.get_invite_preview(token text)
returns table (
  status text, workspace_name text, email extensions.citext, full_name text, first_name text, last_name text
)
language sql stable security definer set search_path = '' as $$
  with found as (
    select i.*, w.name as ws_name,
      case
        when i.accepted_at is not null then 'accepted'
        when i.expires_at <= now() then 'expired'
        else 'valid'
      end as st
    from public.client_invites i
    join public.workspaces w on w.id = i.workspace_id
    where i.token_hash = encode(extensions.digest(token, 'sha256'), 'hex')
  )
  select f.st,
    case when f.st = 'valid' then f.ws_name end,
    case when f.st = 'valid' then f.email end,
    case when f.st = 'valid' then f.full_name end,
    case when f.st = 'valid' then f.first_name end,
    case when f.st = 'valid' then f.last_name end
  from found f
  union all
  select 'not_found', null, null, null, null, null
  where not exists (select 1 from found);
$$;
revoke execute on function public.get_invite_preview(text) from public, anon, authenticated;
grant execute on function public.get_invite_preview(text) to anon, authenticated;

-- 3. Push device cap (L2) ---------------------------------------------------------------------------------------------
-- A user keeps at most 10 devices: when a device is added to a user (a new token, or a phone that changed hands), the
-- least recently refreshed devices beyond 10 are dropped. A refresh of an existing device drops nothing. Done in a
-- trigger so every path that gives a token to a user (register_push_device's insert and hand-over) is covered.
create function private.push_devices_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialise per user so two registrations at once never trim below the cap.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('push_devices_cap:' || new.user_id::text, 0));
  delete from public.push_devices d
  where d.user_id = new.user_id and d.token <> new.token
    and d.token not in (
      select k.token from public.push_devices k
      where k.user_id = new.user_id and k.token <> new.token
      order by k.updated_at desc, k.created_at desc, k.token
      limit 9
    );
  return null;
end;
$$;
revoke execute on function private.push_devices_cap() from public, anon, authenticated, service_role;

create trigger push_devices_cap
  after insert or update of user_id on public.push_devices
  for each row execute function private.push_devices_cap();

-- Trim users already over the cap (keeps the 10 most recently refreshed).
delete from public.push_devices d
using (
  select token, row_number() over (partition by user_id order by updated_at desc, created_at desc, token) as n
  from public.push_devices
) r
where d.token = r.token and r.n > 10;

-- 4. Push dispatch (07 cheap fix 2) ------------------------------------------------------------------------------------
-- The every-minute 'send' job called send-push even with nothing to send (43,200 Edge Function calls a month per
-- project). Now it calls only when a row is due, with the same rule claim_push_batch uses. The Vault check still runs
-- first, so missing secrets keep failing loudly. 'reminders' and 'group-photo-prune' always call (they build or prune
-- their own work). Same as 20261214800300_group_chat_deletion.sql plus the skip.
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

  if p_job = 'send' and not exists (
    select 1 from public.push_outbox o
    where o.sent_at is null and o.not_before <= now() and o.attempts < 5
      and (o.claimed_until is null or o.claimed_until < now())
  ) then
    return;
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
