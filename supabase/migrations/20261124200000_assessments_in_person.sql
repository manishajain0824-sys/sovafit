-- Assessments section (boards AS1–AS6, approved 2026-11-23): run an Initial assessment with someone who isn't a client
-- yet, saved under their name ("In person"), and add it to their client page later. Mirrors the Forms "unlinked person"
-- pattern (client_forms, 20261121011000_forms.sql).
--
--   assessments     client_id and cycle_id may be null for an in-person Initial not linked yet: it then has person_name
--                   (in_person stays true for good: the client page marks it "Done in person"). Only an Initial can be
--                   run before someone joins. Linking ("Add to client", or the invite they accept) gives it a cycle:
--                     * the client has no Initial yet: it becomes the Initial of cycle 1 (or of their empty newest
--                       cycle), and Retest 1 is due 28 days after it, as usual;
--                     * the client already has an Initial: theirs is kept, and the in-person one is filed in its own
--                       cycle under Past cycles (numbered 0, -1, …, so it never becomes the current cycle).
--                   An Undo (a few minutes) puts it back to In person.
--   assessment_cycles  number may be 0 or below, only for those filed cycles. An empty cycle may be deleted (the Undo).
--   client_flags    the "Limitations & injuries" step of the run: for a client it writes their flags as before; for a
--                   person not linked yet the flags hang off the assessment (assessment_id, client_id null) and move
--                   to the client with it.
--
-- Access: unchanged for clients' rows. An unlinked assessment, its tests, results, findings and flags are the coach's
-- only (the workspace's coaches; no client can read assessments, and a client reads flags only through
-- 20261124002000_client_flags_client_access.sql's my_client_flags, which needs client_id = them, so never an unlinked
-- one; a linked one shows in their You tab like any flag the coach added). Linking checks is_client_in, so only
-- a current client of the same workspace. Everything runs as the caller (security invoker) except the invite trigger,
-- which is a private security definer function like the Forms one.

-- 1. Assessments -----------------------------------------------------------------------------------------------------

alter table public.assessments
  alter column client_id drop not null,
  alter column cycle_id drop not null,
  add column person_name text check (person_name is null or (char_length(person_name) between 1 and 80 and person_name = btrim(person_name))),
  add column in_person boolean not null default false,
  -- When it was linked to a client (null while unlinked, and for assessments started on a client page).
  add column attached_at timestamptz,
  -- The link made a new cycle for it (so its Undo removes that cycle, and never one the client already had).
  add column attach_made_cycle boolean not null default false,
  -- An unlinked one waiting for an invite: linked to the person when they accept it (the invite hint, like QN11).
  add column pending_invite_id uuid references public.client_invites on delete set null,
  add constraint assessments_owner check (
    (client_id is not null and cycle_id is not null)
    or (client_id is null and cycle_id is null and person_name is not null and in_person and slot = 'initial')),
  add constraint assessments_waiting_unlinked check (pending_invite_id is null or client_id is null);
create index assessments_unlinked_idx on public.assessments (workspace_id, created_at desc) where client_id is null;
create index assessments_pending_invite_idx on public.assessments (pending_invite_id);

-- Filed in-person cycles take numbers 0, -1, …
alter table public.assessment_cycles drop constraint assessment_cycles_number_check;
alter table public.assessment_cycles add constraint assessment_cycles_number_check check (number between -1000 and 1000);

-- Linking runs with this flag on (attach_in_person_assessment, detach_in_person_assessment, the invite trigger), for
-- its own transaction. A signed-in user can't set it any other way (set_config isn't reachable through the API).
create function public.assessment_attaching() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(current_setting('caltracker.assessment_attach', true), '') = 'on';
$$;
revoke execute on function public.assessment_attaching() from public, anon;
grant execute on function public.assessment_attaching() to authenticated, service_role;

-- A new cycle follows the newest one, and only once that one's Retest 1 is done and nothing in it is half-done. A filed
-- in-person cycle (linking only) goes below the oldest instead.
create or replace function public.assessment_cycles_before_insert() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_newest integer;
  v_newest_id uuid;
begin
  if new.number <= 0 then
    if not public.assessment_attaching() or exists (select 1 from public.assessment_cycles c
        where c.workspace_id = new.workspace_id and c.client_id = new.client_id and c.number <= new.number) then
      raise exception 'The first cycle is cycle 1.' using errcode = '23514';
    end if;
    return new;
  end if;
  select c.number, c.id into v_newest, v_newest_id from public.assessment_cycles c
    where c.workspace_id = new.workspace_id and c.client_id = new.client_id and c.number > 0
    order by c.number desc limit 1;
  if v_newest is null then
    if new.number <> 1 then
      raise exception 'The first cycle is cycle 1.' using errcode = '23514';
    end if;
  elsif new.number <> v_newest + 1
    or not exists (select 1 from public.assessments a where a.cycle_id = v_newest_id and a.slot = 'retest_1' and a.status = 'done')
    or exists (select 1 from public.assessments a where a.cycle_id = v_newest_id and a.status = 'draft') then
    raise exception 'Finish Retest 1 before starting a new cycle.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Slots in order (as before). New here: an in-person one starts unlinked (in_person follows from that); linking and
-- unlinking change only the owner columns, under the flag above, also once it is done; the invite it waits for may
-- change while it is unlinked (also once done).
create or replace function public.assessments_before_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.assessed_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'The date is not valid.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.score is not null then
      raise exception 'An assessment starts as a draft.' using errcode = '23514';
    end if;
    new.in_person := new.client_id is null;
    new.attached_at := null;
    new.attach_made_cycle := false;
    new.pending_invite_id := null;
    if new.client_id is null then
      if new.slot <> 'initial' or new.cycle_id is not null then
        raise exception 'Only an Initial can be run before someone is a client.' using errcode = '23514';
      end if;
    else
      new.person_name := null;
    end if;
    if exists (select 1 from public.assessment_cycles c join public.assessment_cycles mine on mine.id = new.cycle_id
        where c.workspace_id = mine.workspace_id and c.client_id = mine.client_id and c.number > mine.number) then
      raise exception 'Only the newest cycle can take new assessments.' using errcode = '23514';
    end if;
    if (new.slot = 'retest_1' and not exists (select 1 from public.assessments a
          where a.cycle_id = new.cycle_id and a.slot = 'initial' and a.status = 'done'))
      or (new.slot = 'retest_2' and not exists (select 1 from public.assessments a
          where a.cycle_id = new.cycle_id and a.slot = 'retest_1' and a.status = 'done')) then
      raise exception 'Finish the assessment before this one first.' using errcode = '23514';
    end if;
    new.finished_at := null;
    return new;
  end if;

  if (new.workspace_id, new.in_person, new.slot) is distinct from (old.workspace_id, old.in_person, old.slot) then
    raise exception 'This can''t change.' using errcode = '42501';
  end if;
  -- Linking or unlinking: only the owner columns, only an in-person one.
  if (new.client_id, new.cycle_id) is distinct from (old.client_id, old.cycle_id) then
    if not public.assessment_attaching() or not old.in_person
      or (new.status, new.score, new.assessed_on, new.foot_arch_left, new.foot_arch_right, new.note, new.person_name)
        is distinct from (old.status, old.score, old.assessed_on, old.foot_arch_left, old.foot_arch_right, old.note, old.person_name) then
      raise exception 'Add an in-person assessment to a client with Add to client.' using errcode = '42501';
    end if;
    new.attached_at := case when new.client_id is null then null else now() end;
    new.attach_made_cycle := new.client_id is not null
      and coalesce(current_setting('caltracker.assessment_attach_new_cycle', true), '') = 'on';
    new.pending_invite_id := null;
    new.finished_at := old.finished_at;
    new.updated_at := now();
    return new;
  end if;
  new.attached_at := old.attached_at;
  new.attach_made_cycle := old.attach_made_cycle;
  -- A name belongs to an in-person one not linked yet; a client's assessment never takes one.
  if new.person_name is distinct from old.person_name and old.client_id is not null then
    raise exception 'Only an in-person assessment has a name.' using errcode = '42501';
  end if;
  -- The invite an unlinked one waits for (the invite hint): an open invite of the same workspace.
  if new.pending_invite_id is distinct from old.pending_invite_id then
    -- Only a finished one waits for an invite (the invite links finished ones only; a draft would be left behind).
    if old.client_id is not null or (new.pending_invite_id is not null and (old.status <> 'done' or not exists (select 1 from public.client_invites i
        where i.id = new.pending_invite_id and i.workspace_id = old.workspace_id and i.accepted_at is null))) then
      raise exception 'Pick an open invite.' using errcode = '22023';
    end if;
    if (new.status, new.score, new.assessed_on, new.foot_arch_left, new.foot_arch_right, new.note, new.person_name)
        is not distinct from (old.status, old.score, old.assessed_on, old.foot_arch_left, old.foot_arch_right, old.note, old.person_name) then
      new.finished_at := old.finished_at;
      new.updated_at := now();
      return new;
    end if;
  end if;
  if old.status = 'done' then
    raise exception 'A finished assessment cannot change.' using errcode = '23514';
  end if;
  if (new.status, new.score) is distinct from (old.status, old.score) and not public.assessment_write_allowed() then
    raise exception 'Finish an assessment through finish_assessment.' using errcode = '42501';
  end if;
  if old.client_id is null and new.person_name is null then
    raise exception 'An in-person assessment keeps a name.' using errcode = '23514';
  end if;
  new.finished_at := case when new.status = 'done' then now() end;
  new.updated_at := now();
  return new;
end;
$$;

grant insert (person_name) on public.assessments to authenticated;
grant update (client_id, cycle_id, person_name, pending_invite_id) on public.assessments to authenticated;
grant delete on public.assessment_cycles to authenticated;

-- Policies: an unlinked one (client_id null) is the workspace coaches' alone; a client's as before (current client).
drop policy assessments_insert on public.assessments;
create policy assessments_insert on public.assessments for insert to authenticated
  with check (public.is_coach_of(workspace_id) and (client_id is null or public.is_client_in(workspace_id, client_id)));
drop policy assessments_update on public.assessments;
create policy assessments_update on public.assessments for update to authenticated
  using (public.is_coach_of(workspace_id) and (status = 'draft' or client_id is null or in_person))
  with check (public.is_coach_of(workspace_id) and (client_id is null or public.is_client_in(workspace_id, client_id)));
-- A draft of a current client (Cancel), or an unlinked one at any time (the coach's own record, like a filled form).
drop policy assessments_delete on public.assessments;
create policy assessments_delete on public.assessments for delete to authenticated
  using (public.is_coach_of(workspace_id)
    and (client_id is null or (status = 'draft' and public.is_client_in(workspace_id, client_id))));

-- An empty cycle (left by an Undo of a link) may go. The trigger takes the same per-client lock as start_assessment and
-- attach, then looks again: a cycle an assessment is being started in (not committed yet when the delete began) stays.
create function public.assessment_cycles_before_delete() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- Deletes cascading from a client, a workspace or an account, and the service role, are not held up.
  if current_user <> 'authenticated' or pg_trigger_depth() > 1 then
    return old;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessments:' || old.workspace_id::text || ':' || old.client_id::text, 0));
  if exists (select 1 from public.assessments a where a.cycle_id = old.id) then
    return null;
  end if;
  return old;
end;
$$;
revoke execute on function public.assessment_cycles_before_delete() from public, anon, authenticated;
create trigger assessment_cycles_before_delete before delete on public.assessment_cycles
  for each row execute function public.assessment_cycles_before_delete();

create policy assessment_cycles_delete on public.assessment_cycles for delete to authenticated
  using (public.is_coach_of(workspace_id)
    and not exists (select 1 from public.assessments a where a.cycle_id = assessment_cycles.id));

drop policy assessment_tests_insert on public.assessment_tests;
create policy assessment_tests_insert on public.assessment_tests for insert to authenticated
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_tests.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
drop policy assessment_tests_update on public.assessment_tests;
create policy assessment_tests_update on public.assessment_tests for update to authenticated
  using (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.status = 'draft'))
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_tests.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));

drop policy assessment_checkpoint_results_insert on public.assessment_checkpoint_results;
create policy assessment_checkpoint_results_insert on public.assessment_checkpoint_results for insert to authenticated
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessment_tests t
    join public.assessments a on a.id = t.assessment_id
    where t.id = test_id and t.workspace_id = assessment_checkpoint_results.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
drop policy assessment_checkpoint_results_delete on public.assessment_checkpoint_results;
create policy assessment_checkpoint_results_delete on public.assessment_checkpoint_results for delete to authenticated
  using (public.is_coach_of(workspace_id) and exists (select 1 from public.assessment_tests t
    join public.assessments a on a.id = t.assessment_id
    where t.id = test_id and a.status = 'draft' and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));

drop policy assessment_measure_results_insert on public.assessment_measure_results;
create policy assessment_measure_results_insert on public.assessment_measure_results for insert to authenticated
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessment_tests t
    join public.assessments a on a.id = t.assessment_id
    where t.id = test_id and t.workspace_id = assessment_measure_results.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
drop policy assessment_measure_results_delete on public.assessment_measure_results;
create policy assessment_measure_results_delete on public.assessment_measure_results for delete to authenticated
  using (public.is_coach_of(workspace_id) and exists (select 1 from public.assessment_tests t
    join public.assessments a on a.id = t.assessment_id
    where t.id = test_id and a.status = 'draft' and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));

drop policy assessment_muscle_marks_insert on public.assessment_muscle_marks;
create policy assessment_muscle_marks_insert on public.assessment_muscle_marks for insert to authenticated
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_muscle_marks.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
drop policy assessment_muscle_marks_delete on public.assessment_muscle_marks;
create policy assessment_muscle_marks_delete on public.assessment_muscle_marks for delete to authenticated
  using (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_muscle_marks.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));

drop policy assessment_checks_insert on public.assessment_checks;
create policy assessment_checks_insert on public.assessment_checks for insert to authenticated
  with check (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_checks.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
drop policy assessment_checks_delete on public.assessment_checks;
create policy assessment_checks_delete on public.assessment_checks for delete to authenticated
  using (public.is_coach_of(workspace_id) and exists (select 1 from public.assessments a
    where a.id = assessment_id and a.workspace_id = assessment_checks.workspace_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id))));
-- Exercise picks stay a client's only (they make the client's suggested workout).

-- save_assessment_review: as before, and also for an unlinked draft.
create or replace function public.save_assessment_review(p_assessment_id uuid, p_marks jsonb, p_checks jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_ws uuid;
begin
  if jsonb_typeof(p_marks) is distinct from 'array' or jsonb_typeof(p_checks) is distinct from 'array'
    or jsonb_array_length(p_marks) > 44 or jsonb_array_length(p_checks) > 20 then
    raise exception 'The findings are not valid.' using errcode = '22023';
  end if;
  select a.workspace_id into v_ws from public.assessments a
    where a.id = p_assessment_id and a.status = 'draft'
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id));
  if v_ws is null then
    raise exception 'These findings can''t be changed.' using errcode = '42501';
  end if;
  delete from public.assessment_muscle_marks where assessment_id = p_assessment_id;
  insert into public.assessment_muscle_marks (assessment_id, workspace_id, muscle_id, side, status, review, sources)
    select p_assessment_id, v_ws, m.muscle_id, m.side, m.status, m.review,
      coalesce((select array_agg(s) from jsonb_array_elements_text(coalesce(m.sources, '[]'::jsonb)) as s), '{}')
    from jsonb_to_recordset(p_marks) as m(muscle_id text, side text, status text, review text, sources jsonb);
  delete from public.assessment_checks where assessment_id = p_assessment_id;
  insert into public.assessment_checks (assessment_id, workspace_id, check_id)
    select distinct p_assessment_id, v_ws, c from jsonb_array_elements_text(p_checks) as c;
end;
$$;

-- start_assessment: as before, but only cycles 1, 2, … count as "the newest" (a filed in-person cycle, numbered 0 or
-- below, is never current, also when an Undo left it as the client's only cycle).
create or replace function public.start_assessment(
  p_workspace_id uuid,
  p_client_id uuid,
  p_slot text,
  p_new_cycle boolean,
  p_assessed_on date,
  p_foot_arch_left text,
  p_foot_arch_right text,
  p_note text,
  p_test_keys text[]
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_cycle uuid;
  v_number integer;
  v_id uuid;
  v_count integer;
begin
  if not public.is_coach_of(p_workspace_id) or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You can''t assess this client.' using errcode = '42501';
  end if;
  -- One start at a time per client, before anything is read: two starts (a Retest 2 and "+ New cycle", say) can't
  -- both pass the order checks against the same picture of the cycles.
  perform pg_advisory_xact_lock(hashtextextended('assessments:' || p_workspace_id::text || ':' || p_client_id::text, 0));
  if p_test_keys is null or cardinality(p_test_keys) not between 1 and 20
    or cardinality(p_test_keys) <> (select count(distinct k) from unnest(p_test_keys) k) then
    raise exception 'Pick between 1 and 20 different tests.' using errcode = '22023';
  end if;

  select c.id, c.number into v_cycle, v_number from public.assessment_cycles c
    where c.workspace_id = p_workspace_id and c.client_id = p_client_id and c.number > 0
    order by c.number desc limit 1;
  if p_new_cycle or v_cycle is null then
    if p_slot <> 'initial' then
      raise exception 'A new cycle starts with its Initial.' using errcode = '22023';
    end if;
    insert into public.assessment_cycles (workspace_id, client_id, number)
      values (p_workspace_id, p_client_id, coalesce(v_number, 0) + 1)
      returning id into v_cycle;
  end if;

  insert into public.assessments (workspace_id, client_id, cycle_id, slot, assessed_on, foot_arch_left, foot_arch_right, note)
    values (p_workspace_id, p_client_id, v_cycle, p_slot, p_assessed_on, p_foot_arch_left, p_foot_arch_right, coalesce(p_note, ''))
    returning id into v_id;

  insert into public.assessment_tests (workspace_id, assessment_id, position, definition_id)
    select p_workspace_id, v_id, (k.ord - 1)::smallint, d.id
    from unnest(p_test_keys) with ordinality as k(key, ord)
    join lateral (
      select x.id from public.assessment_test_definitions x
      where x.test_key = k.key and (x.workspace_id is null or x.workspace_id = p_workspace_id) and x.retired_at is null
      order by (x.workspace_id is null), x.version desc
      limit 1
    ) d on true;
  get diagnostics v_count = row_count;
  if v_count <> cardinality(p_test_keys) then
    raise exception 'That test is not in the library.' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

-- start_in_person_assessment: an Initial for someone not in the app yet, saved under their name. Same test rules as
-- start_assessment. Returns the new assessment's id.
create function public.start_in_person_assessment(
  p_workspace_id uuid,
  p_person_name text,
  p_assessed_on date,
  p_foot_arch_left text,
  p_foot_arch_right text,
  p_note text,
  p_test_keys text[]
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_count integer;
  v_name text := btrim(coalesce(p_person_name, ''));
begin
  if not public.is_coach_of(p_workspace_id) then
    raise exception 'You can''t assess here.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Type a name.' using errcode = '22023';
  end if;
  if p_test_keys is null or cardinality(p_test_keys) not between 1 and 20
    or cardinality(p_test_keys) <> (select count(distinct k) from unnest(p_test_keys) k) then
    raise exception 'Pick between 1 and 20 different tests.' using errcode = '22023';
  end if;
  insert into public.assessments (workspace_id, client_id, cycle_id, slot, person_name, assessed_on, foot_arch_left, foot_arch_right, note)
    values (p_workspace_id, null, null, 'initial', v_name, p_assessed_on, p_foot_arch_left, p_foot_arch_right, coalesce(p_note, ''))
    returning id into v_id;
  insert into public.assessment_tests (workspace_id, assessment_id, position, definition_id)
    select p_workspace_id, v_id, (k.ord - 1)::smallint, d.id
    from unnest(p_test_keys) with ordinality as k(key, ord)
    join lateral (
      select x.id from public.assessment_test_definitions x
      where x.test_key = k.key and (x.workspace_id is null or x.workspace_id = p_workspace_id) and x.retired_at is null
      order by (x.workspace_id is null), x.version desc
      limit 1
    ) d on true;
  get diagnostics v_count = row_count;
  if v_count <> cardinality(p_test_keys) then
    raise exception 'That test is not in the library.' using errcode = '22023';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.start_in_person_assessment(uuid, text, date, text, text, text, text[]) from public, anon;
grant execute on function public.start_in_person_assessment(uuid, text, date, text, text, text, text[]) to authenticated;

-- 2. Flags from the run ------------------------------------------------------------------------------------------------

alter table public.client_flags
  alter column client_id drop not null,
  -- Set for flags noted in an in-person assessment before the person was a client; they move with it.
  add column assessment_id uuid,
  add constraint client_flags_assessment_fkey foreign key (assessment_id, workspace_id)
    references public.assessments (id, workspace_id) on delete cascade,
  add constraint client_flags_owner check (client_id is not null or assessment_id is not null);
create index client_flags_assessment_idx on public.client_flags (assessment_id, workspace_id);

grant insert (assessment_id) on public.client_flags to authenticated;
grant update (client_id) on public.client_flags to authenticated;

-- A flag's person changes only with its in-person assessment (linking, or its Undo), and stays on its assessment.
create function public.client_flags_before_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (new.workspace_id, new.assessment_id) is distinct from (old.workspace_id, old.assessment_id)
    or (new.client_id is distinct from old.client_id and (not public.assessment_attaching() or old.assessment_id is null)) then
    raise exception 'A flag stays with its client.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.client_flags_before_update() from public, anon, authenticated;
create trigger client_flags_before_update before update on public.client_flags
  for each row execute function public.client_flags_before_update();

-- A flag noted for an in-person assessment waits for a link that may be running right now (attach locks the
-- assessment row first): after it, the flag goes to the client the assessment now belongs to, never left behind.
create function public.client_flags_before_insert() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_client uuid;
begin
  if new.assessment_id is not null and new.client_id is null then
    select a.client_id into v_client from public.assessments a
      where a.id = new.assessment_id and a.workspace_id = new.workspace_id
      for share;
    new.client_id := v_client;
  end if;
  return new;
end;
$$;
revoke execute on function public.client_flags_before_insert() from public, anon, authenticated;
create trigger client_flags_before_insert before insert on public.client_flags
  for each row execute function public.client_flags_before_insert();

drop policy client_flags_insert on public.client_flags;
create policy client_flags_insert on public.client_flags for insert to authenticated
  with check (public.is_coach_of(workspace_id) and (
    -- A client's own flag names no assessment (so deleting someone else's in-person one can never take it along).
    (assessment_id is null and public.is_client_in(workspace_id, client_id))
    -- …or its in-person assessment was linked to this client while it was being added (the trigger above).
    -- Only ever an in-person one: a flag on a client's own assessment would go when that draft is cancelled.
    or (assessment_id is not null and public.is_client_in(workspace_id, client_id) and exists (select 1 from public.assessments a
          where a.id = assessment_id and a.workspace_id = client_flags.workspace_id and a.client_id = client_flags.client_id
            and a.in_person))
    or (client_id is null and exists (select 1 from public.assessments a
          where a.id = assessment_id and a.workspace_id = client_flags.workspace_id and a.client_id is null and a.in_person))));
drop policy client_flags_update on public.client_flags;
create policy client_flags_update on public.client_flags for update to authenticated
  using (public.is_coach_of(workspace_id))
  with check (public.is_coach_of(workspace_id) and (public.is_client_in(workspace_id, client_id) or client_id is null));

-- 3. Linking ------------------------------------------------------------------------------------------------------------

-- Gives an unlinked, finished in-person assessment to a client (see the top). Runs as the caller: the cycle insert, the
-- update and the flags go through RLS and the triggers above. Returns 'initial' or 'past'.
create function public.attach_in_person_assessment(p_assessment uuid, p_client uuid) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  v public.assessments;
  v_cycle uuid;
  v_number integer;
  v_where text := 'initial';
  v_made boolean := false;
  v_system boolean := coalesce(current_setting('caltracker.assessment_attach_invite', true), '') = 'on';
begin
  select a.* into v from public.assessments a where a.id = p_assessment and a.client_id is null for update;
  if v.id is null or not (v_system or public.is_coach_of(v.workspace_id)) then
    raise exception 'This assessment can''t be added.' using errcode = '42501';
  end if;
  -- A current client of the same workspace (the invite path: the person who just joined).
  if not (case when v_system
              then exists (select 1 from public.workspace_members m
                           where m.workspace_id = v.workspace_id and m.user_id = p_client and m.role = 'client')
              else public.is_client_in(v.workspace_id, p_client) end) then
    raise exception 'Pick a current client.' using errcode = '42501';
  end if;
  if v.status <> 'done' then
    raise exception 'Finish the assessment before adding it.' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessments:' || v.workspace_id::text || ':' || p_client::text, 0));
  perform set_config('caltracker.assessment_attach', 'on', true);
  if exists (select 1 from public.assessments a where a.workspace_id = v.workspace_id and a.client_id = p_client and a.slot = 'initial') then
    -- Theirs stays: this one goes under Past cycles, below the oldest.
    select least(min(c.number), 1) - 1 into v_number from public.assessment_cycles c
      where c.workspace_id = v.workspace_id and c.client_id = p_client;
    insert into public.assessment_cycles (workspace_id, client_id, number) values (v.workspace_id, p_client, v_number)
      returning id into v_cycle;
    v_made := true;
    v_where := 'past';
  else
    select c.id into v_cycle from public.assessment_cycles c
      where c.workspace_id = v.workspace_id and c.client_id = p_client and c.number > 0
      order by c.number desc limit 1;
    if v_cycle is null then
      insert into public.assessment_cycles (workspace_id, client_id, number) values (v.workspace_id, p_client, 1)
        returning id into v_cycle;
      v_made := true;
    end if;
  end if;
  -- The invite path runs signed in as the person joining: the cycle is still the coach's work.
  if v_system then
    update public.assessment_cycles set created_by = v.coach_id where id = v_cycle;
  end if;
  perform set_config('caltracker.assessment_attach_new_cycle', case when v_made then 'on' else '' end, true);
  update public.assessments set client_id = p_client, cycle_id = v_cycle where id = v.id;
  perform set_config('caltracker.assessment_attach_new_cycle', '', true);
  update public.client_flags set client_id = p_client where assessment_id = v.id and client_id is null;
  perform set_config('caltracker.assessment_attach', '', true);
  return v_where;
end;
$$;
revoke execute on function public.attach_in_person_assessment(uuid, uuid) from public, anon;
grant execute on function public.attach_in_person_assessment(uuid, uuid) to authenticated;

-- The Undo of a link: back to In person, within 15 minutes, while the person is still a current client and nothing else
-- was added to its cycle. Its flags go back with it; the cycle goes only if the link made it (an empty cycle the client
-- already had stays). Returns false when there is nothing to undo.
create function public.detach_in_person_assessment(p_assessment uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  v public.assessments;
begin
  select a.* into v from public.assessments a
    where a.id = p_assessment and a.in_person and a.client_id is not null and public.is_coach_of(a.workspace_id)
      and a.attached_at > now() - interval '15 minutes'
      and public.is_client_in(a.workspace_id, a.client_id)
    for update;
  if v.id is null then
    return false;
  end if;
  -- The same per-client lock as start_assessment and attach: a retest being started can't slip into the cycle unseen.
  perform pg_advisory_xact_lock(hashtextextended('assessments:' || v.workspace_id::text || ':' || v.client_id::text, 0));
  if exists (select 1 from public.assessments o where o.cycle_id = v.cycle_id and o.id <> v.id) then
    return false;
  end if;
  perform set_config('caltracker.assessment_attach', 'on', true);
  update public.assessments set client_id = null, cycle_id = null where id = v.id;
  update public.client_flags set client_id = null where assessment_id = v.id and client_id = v.client_id;
  if v.attach_made_cycle then
    delete from public.assessment_cycles c where c.id = v.cycle_id;
  end if;
  perform set_config('caltracker.assessment_attach', '', true);
  return true;
end;
$$;
revoke execute on function public.detach_in_person_assessment(uuid) from public, anon;
grant execute on function public.detach_in_person_assessment(uuid) to authenticated;

-- An accepted invite takes the finished in-person assessments waiting for it (one still in progress stays In person).
-- Security definer: the person joining can't read assessments; the flag lets attach_in_person_assessment link them for
-- the system. Private, and not callable by anyone.
create function private.assessments_attach_invited() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform set_config('caltracker.assessment_attach_invite', 'on', true);
  for v_id in
    select a.id from public.assessments a
    where a.pending_invite_id = new.id and a.client_id is null and a.workspace_id = new.workspace_id and a.status = 'done'
    order by a.assessed_on, a.created_at
  loop
    perform public.attach_in_person_assessment(v_id, new.accepted_by);
  end loop;
  perform set_config('caltracker.assessment_attach_invite', '', true);
  return null;
end;
$$;
revoke execute on function private.assessments_attach_invited() from public, anon, authenticated, service_role;
create trigger client_invites_attach_assessments
  after update of accepted_at on public.client_invites
  for each row
  when (old.accepted_at is null and new.accepted_at is not null and new.accepted_by is not null)
  execute function private.assessments_attach_invited();
