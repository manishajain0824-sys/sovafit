-- Clients see and add their own injuries & limitations (the iPhone app's You tab; coach Luca's request, mockup
-- approved 2026-11-24). Follows 20261121000500_client_flags.sql, where flags were coach-only.
--
-- What changes
--   * client_note: the client's own words ("Anything Luca should know?"). The coach reads it; only the client writes it.
--     The existing `note` stays the coach's private note: the client never reads it.
--   * client_change / client_changed_at: what the client last did (added / updated / healed) and when, and
--     coach_seen_at: when the coach last looked. A client change the coach hasn't seen is his notification (Home ›
--     Needs attention, like a submitted form), "Vera added: Right knee · Pain".
--   * Four security definer functions are the client's only way in: my_client_flags (read), save_my_client_flag (add
--     or change), set_my_client_flag_healed and delete_my_client_flag.
--
-- Why functions and not a client SELECT policy: RLS picks rows, not columns, and column grants are per role (every
-- signed-in person is `authenticated`). A client policy on the table would let the client select the coach's `note`
-- on their own flags, and UPDATE / DELETE with a WHERE need SELECT too. So the table's policies stay coach-only, exactly
-- as before (the coach website and the two-step RESTRICTIVE policy are untouched), and the client goes through
-- functions that return every column except `note` and change only flags the client added.
--
-- Who may do what (each function checks it; is_client_in also ends access for a past client)
--   client (current, in that workspace)  reads their own flags on a body part (General flags, which are only the
--                                        coach's old free-text note, stay coach-only); adds flags for themselves
--                                        (created_by = them); changes, heals, reopens and deletes only those.
--   coach                                unchanged: reads every flag of the workspace (with client_note and who added
--                                        it), adds, resolves and deletes; now also marks client changes seen.
--   everyone else                        nothing.
--
-- Older apps: build 13 never reads client_flags or these functions, and the coach site's existing selects name their
-- columns, so adding columns changes nothing they read.

alter table public.client_flags
  add column client_note text not null default '' check (char_length(client_note) <= 2000),
  add column client_change text check (client_change in ('added', 'updated', 'healed')),
  add column client_changed_at timestamptz,
  add column coach_seen_at timestamptz,
  add constraint client_flags_client_change check ((client_change is null) = (client_changed_at is null));

-- Unseen client changes per workspace: Home's Needs attention.
create index client_flags_unseen_idx on public.client_flags (workspace_id, client_changed_at desc)
  where client_changed_at is not null and coach_seen_at is null;

-- The coach may mark changes seen (his update policy already limits it to his current clients). client_note,
-- client_change and client_changed_at are written only by the functions below.
grant update (coach_seen_at) on public.client_flags to authenticated;

-- ---------- The client's reads ----------

-- The caller's flags in a workspace where they are a client now, newest first. Never the coach's note. added_by_name
-- is the first name of whoever added it when that was not the client (the coach), else null.
create function public.my_client_flags(p_workspace_id uuid)
returns table (
  id uuid, region text, side text, type text, since date, client_note text, status text, resolved_on date,
  created_at timestamptz, added_by_me boolean, added_by_name text
)
language sql stable security definer set search_path = '' as $$
  select f.id, f.region, f.side, f.type, f.since, f.client_note, f.status, f.resolved_on, f.created_at,
    f.created_by is not null and f.created_by = f.client_id,
    case when f.created_by is not null and f.created_by <> f.client_id then nullif(private.push_first_name(f.created_by), '') end
  from public.client_flags f
  where f.workspace_id = p_workspace_id
    and f.client_id = (select auth.uid())
    and f.region is not null
    and public.is_client_in(p_workspace_id, (select auth.uid()))
  order by f.since desc, f.created_at desc
  limit 200;
$$;

-- ---------- The client's writes ----------

-- Adds a flag (no p_flag_id) or changes one the caller added. Returns its id. The table's checks still apply
-- (region catalogue, side, type, note length); the date may be today in any time zone at the latest.
create function public.save_my_client_flag(
  p_workspace_id uuid, p_region text, p_side text, p_type text, p_since date, p_note text, p_flag_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null or p_workspace_id is null or not public.is_client_in(p_workspace_id, v_uid) then
    raise exception 'Only a current client can add their own injuries.' using errcode = '42501';
  end if;
  if p_region is null then
    raise exception 'Pick where it is.' using errcode = '23514';
  end if;
  if p_since is null or p_since > current_date + 1 then
    raise exception 'Pick today or an earlier day.' using errcode = '23514';
  end if;
  if p_flag_id is null then
    insert into public.client_flags (workspace_id, client_id, region, side, type, since, client_note, created_by,
      client_change, client_changed_at)
    values (p_workspace_id, v_uid, p_region, p_side, p_type, p_since, btrim(coalesce(p_note, '')), v_uid, 'added', now())
    returning id into v_id;
  else
    update public.client_flags f
    set region = p_region, side = p_side, type = p_type, since = p_since, client_note = btrim(coalesce(p_note, '')),
      client_change = case when f.client_change = 'added' and f.coach_seen_at is null then 'added' else 'updated' end,
      client_changed_at = now(), coach_seen_at = null
    where f.id = p_flag_id and f.workspace_id = p_workspace_id and f.client_id = v_uid and f.created_by = v_uid
    returning f.id into v_id;
    if v_id is null then
      raise exception 'You can change only the injuries you added.' using errcode = '42501';
    end if;
  end if;
  return v_id;
end;
$$;

-- Healed (on the client's today, p_on) or open again, for a flag the caller added.
create function public.set_my_client_flag_healed(p_flag_id uuid, p_healed boolean, p_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if p_healed is null or (p_healed and (p_on is null or p_on < current_date - 1 or p_on > current_date + 1)) then
    raise exception 'Pick today.' using errcode = '23514';
  end if;
  update public.client_flags f
  set status = case when p_healed then 'resolved' else 'open' end,
    resolved_on = case when p_healed then greatest(p_on, f.since) end,
    client_change = case when p_healed then 'healed' else 'updated' end,
    client_changed_at = now(), coach_seen_at = null
  where f.id = p_flag_id and f.client_id = v_uid and f.created_by = v_uid
    and public.is_client_in(f.workspace_id, v_uid)
  returning f.id into v_id;
  if v_id is null then
    raise exception 'You can change only the injuries you added.' using errcode = '42501';
  end if;
end;
$$;

-- Deletes a flag the caller added. False when there is no such flag (already gone, or not theirs).
create function public.delete_my_client_flag(p_flag_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  delete from public.client_flags f
  where f.id = p_flag_id and f.client_id = v_uid and f.created_by = v_uid
    and public.is_client_in(f.workspace_id, v_uid)
  returning f.id into v_id;
  return v_id is not null;
end;
$$;

revoke execute on function public.my_client_flags(uuid), public.save_my_client_flag(uuid, text, text, text, date, text, uuid),
  public.set_my_client_flag_healed(uuid, boolean, date), public.delete_my_client_flag(uuid) from public, anon;
grant execute on function public.my_client_flags(uuid), public.save_my_client_flag(uuid, text, text, text, date, text, uuid),
  public.set_my_client_flag_healed(uuid, boolean, date), public.delete_my_client_flag(uuid) to authenticated, service_role;
