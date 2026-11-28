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
