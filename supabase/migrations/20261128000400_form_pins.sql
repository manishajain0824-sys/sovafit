-- Pinned forms on the coach's Home (2026-11-28, approved from coach feedback; docs/superpowers/specs/
-- 2026-11-28-home-pinned-forms-design.md).
--
-- form_pins  one row per form template a coach pinned to his Home, with its place in his order. Pins belong to one
--            coach user (the owner and each staff member have their own) inside a workspace he coaches, so they
--            follow him across devices. A deleted template drops off every pin list (on delete cascade).
--
-- Access
--   the coach himself  reads, adds, reorders and removes his own pins, only for templates of a workspace he coaches
--                      (is_coach_of, which includes the secure-session check).
--   everyone else      nothing: other coaches of the same workspace, other workspaces, clients, anon.
--   Column grants keep coach_id (always auth.uid()), workspace_id and template_id fixed: only position changes.

create table public.form_pins (
  coach_id uuid not null default auth.uid() references auth.users on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  template_id uuid not null references public.form_templates on delete cascade,
  position integer not null default 0 check (position between 0 and 10000),
  created_at timestamptz not null default now(),
  primary key (coach_id, template_id)
);
create index form_pins_coach_order_idx on public.form_pins (coach_id, workspace_id, position);
create index form_pins_template_idx on public.form_pins (template_id);
create index form_pins_workspace_idx on public.form_pins (workspace_id);

revoke all on table public.form_pins from anon, authenticated, service_role;
grant select, delete on public.form_pins to authenticated;
grant insert (workspace_id, template_id, position) on public.form_pins to authenticated;
grant update (position) on public.form_pins to authenticated;
grant select, insert, update, delete on public.form_pins to service_role;

alter table public.form_pins enable row level security;

create policy form_pins_select on public.form_pins for select to authenticated
  using (coach_id = (select auth.uid()) and public.is_coach_of(workspace_id));
-- Only a template of the same workspace.
create policy form_pins_insert on public.form_pins for insert to authenticated
  with check (
    coach_id = (select auth.uid()) and public.is_coach_of(workspace_id)
    and exists (select 1 from public.form_templates t where t.id = template_id and t.workspace_id = form_pins.workspace_id)
  );
create policy form_pins_update on public.form_pins for update to authenticated
  using (coach_id = (select auth.uid()) and public.is_coach_of(workspace_id))
  with check (coach_id = (select auth.uid()) and public.is_coach_of(workspace_id));
create policy form_pins_delete on public.form_pins for delete to authenticated
  using (coach_id = (select auth.uid()) and public.is_coach_of(workspace_id));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.form_pins as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

-- 2. Order -------------------------------------------------------------------------------------------------------------

-- The coach's new order in one statement: the ids given come first in that order, any other pin of his keeps its
-- relative place after them, and positions become 0, 1, 2… again (so they never creep up to the limit). Security
-- invoker: RLS and the column grants apply, so only the caller's own pins in a workspace he coaches can move, and an
-- id that isn't pinned is never pinned by this.
create function public.set_form_pin_order(p_workspace uuid, p_ids uuid[]) returns void
language sql security invoker set search_path = '' as $$
  with ranked as (
    select p.template_id,
      (row_number() over (order by array_position(p_ids, p.template_id) nulls last, p.position, p.created_at, p.template_id) - 1)::integer as pos
    from public.form_pins p
    where p.coach_id = (select auth.uid()) and p.workspace_id = p_workspace
  )
  update public.form_pins p set position = r.pos
  from ranked r
  where p.coach_id = (select auth.uid()) and p.workspace_id = p_workspace and p.template_id = r.template_id
    and p.position is distinct from r.pos;
$$;

-- Pin a form (at place p_at, 0 = top; at the end when null or past the end), or move it there when it is already
-- pinned. One call, so Undo of an unpin puts the form back where it was. Security invoker: the insert is checked by
-- RLS (a template of a workspace the caller coaches), and fails with 42501 otherwise.
create function public.pin_form(p_workspace uuid, p_template uuid, p_at integer default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_ids uuid[];
  v_at integer;
begin
  insert into public.form_pins (workspace_id, template_id, position)
  values (p_workspace, p_template, 10000)
  on conflict (coach_id, template_id) do nothing;
  select coalesce(array_agg(p.template_id order by p.position, p.created_at, p.template_id), '{}') into v_ids
  from public.form_pins p
  where p.coach_id = (select auth.uid()) and p.workspace_id = p_workspace and p.template_id <> p_template;
  v_at := least(greatest(coalesce(p_at, cardinality(v_ids)), 0), cardinality(v_ids));
  v_ids := v_ids[1:v_at] || p_template || v_ids[v_at + 1:cardinality(v_ids)];
  perform public.set_form_pin_order(p_workspace, v_ids);
end;
$$;

revoke execute on function public.set_form_pin_order(uuid, uuid[]), public.pin_form(uuid, uuid, integer) from public, anon;
grant execute on function public.set_form_pin_order(uuid, uuid[]), public.pin_form(uuid, uuid, integer) to authenticated, service_role;

-- 3. Leaving the workspace ---------------------------------------------------------------------------------------------

-- A coach removed from a workspace (or no longer owner/staff there) loses his pins in it, so nothing of his is left
-- behind that nobody can see or clear.
create function private.form_pins_member_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.role not in ('owner', 'staff') then
    delete from public.form_pins where coach_id = old.user_id and workspace_id = old.workspace_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.form_pins_member_gone() from public, anon, authenticated, service_role;
create trigger workspace_members_form_pins_gone after delete or update of role on public.workspace_members
  for each row execute function private.form_pins_member_gone();
