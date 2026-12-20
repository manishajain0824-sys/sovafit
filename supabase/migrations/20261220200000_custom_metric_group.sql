-- Metric group (MJ 19 Dec): a client puts a metric they added in a Metrics group (Body / Fitness / Heart and sleep /
-- Other) on Add a metric, and changes it later (⋯ > Change group…). The built-in metrics keep their fixed groups
-- (packages/shared/src/metrics/groups.ts); this only stores a custom metric's group.
--
-- 1. custom_metrics.metric_group: one of the four, 'other' by default (every metric made before today stays in Other,
--    where it showed already). Additive and non-destructive; adding a column with a constant default is instant.
-- 2. Writable on insert and update by `authenticated` (column grants, as name and kind). RLS is unchanged: the same
--    policies decide who may write the row at all (coaches of the workspace; a client only their own metric).
-- 3. private.custom_metrics_before_write: a client may now change metric_group too, besides name and archived_at; any
--    other change on their own metric is still refused (42501). Whoever made the metric sets its group: a coach may
--    not regroup a client-made metric (42501). The rest of the function is unchanged.
--
-- Deploy before the app update (OTA) that reads metric_group: the app asks for this column.

set local lock_timeout = '5s';

alter table public.custom_metrics
  add column metric_group text not null default 'other'
    constraint custom_metrics_metric_group_check check (metric_group in ('body', 'fitness', 'heart_sleep', 'other'));

grant insert (metric_group), update (metric_group) on public.custom_metrics to authenticated;

create or replace function private.custom_metrics_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_is_coach boolean := v_uid is not null
    and new.workspace_id = any ((select public.my_coach_workspaces())::uuid[]);
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.created_by_role := case when v_is_coach then 'coach' else 'client' end;
    end if;
  else
    -- created_by is left alone: nobody may update it (no grant), and deleting its user sets it to null (on delete
    -- set null runs as an update, which this trigger must not undo).
    new.created_by_role := old.created_by_role;
    -- A client only renames, regroups or removes (archives) their own metric: every other column stays as it is.
    if v_uid is not null and not v_is_coach
      and to_jsonb(new) - 'name' - 'archived_at' - 'created_by' - 'metric_group'
        is distinct from to_jsonb(old) - 'name' - 'archived_at' - 'created_by' - 'metric_group' then
      raise exception 'You can only rename, regroup or remove this metric.' using errcode = '42501';
    end if;
    -- Whoever made the metric sets its group: a coach never regroups one a client made.
    if v_is_coach and old.created_by_role = 'client' and new.metric_group is distinct from old.metric_group then
      raise exception 'Only the client who made this metric can change its group.' using errcode = '42501';
    end if;
    -- Nothing that decides a name clash changed.
    if new.name = old.name and new.client_id is not distinct from old.client_id
      and (new.archived_at is null) = (old.archived_at is null) then
      return new;
    end if;
  end if;

  if new.archived_at is not null then
    return new;
  end if;
  -- Only for a caller who may write this row; RLS refuses the rest (42501) without a name check.
  if v_uid is not null and not v_is_coach
    and not coalesce(new.client_id = v_uid
      and new.workspace_id = any ((select public.my_client_workspaces())::uuid[]), false) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.workspace_id::text, 42));
  if exists (
    select 1 from public.custom_metrics c
    where c.workspace_id = new.workspace_id
      and c.id <> new.id
      and c.archived_at is null
      and lower(c.name) = lower(new.name)
      and (c.client_id is null
        or c.client_id = new.client_id
        -- An all-client metric clashes with a one-client one only while that client is still in the workspace: a
        -- client who left sees neither, so their old metrics never block a name.
        or (new.client_id is null and exists (
          select 1 from public.workspace_members m
          where m.workspace_id = new.workspace_id and m.user_id = c.client_id and m.role = 'client')))
  ) then
    raise exception 'A metric with this name already exists.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function private.custom_metrics_before_write() from public, anon, authenticated, service_role;
