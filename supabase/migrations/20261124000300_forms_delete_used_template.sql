-- Deleting a form template that was already used (bug: "Couldn't delete the form.").
--
-- client_forms.template_id is "on delete set null": the template may be deleted later and the form keeps its own
-- frozen copy (snapshot). But client_forms_before_update refused every change to template_id, and the lock on
-- submitted forms refused it again, so the cascade raised 42501 and the delete failed for any template ever sent.
--
-- Now the trigger lets exactly one more change through: template_id from a template that no longer exists to null,
-- with no other column changed (updated_at is kept as it was: the form itself was not edited). That is only what the
-- cascade does, at any status, submitted included. Everything else is as before:
--   - signed-in users still have no update right on template_id, so nobody (coach, client, another workspace) can set
--     it directly, to null or anything else;
--   - even a privileged caller can't null it while the template still exists, or change it along with anything else;
--   - the lock on submitted forms and every other rule are unchanged.
-- The function body below is 20261121011000_forms.sql's, plus the block marked "Deleted template".

create or replace function public.client_forms_before_update() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_coach boolean := public.is_coach_of(old.workspace_id);
  v_system boolean := auth.uid() is null or coalesce(current_setting('caltracker.form_attach', true), '') = 'on';
  v_changed text[];
  v_allowed text[];
begin
  select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
  from jsonb_each(to_jsonb(new)) n
  where n.value is distinct from (to_jsonb(old) -> n.key) and n.key <> 'updated_at';

  -- Deleted template: the "on delete set null" cascade from form_templates. Only template_id moves, to null, and its
  -- template is really gone (the cascade runs after the delete, as the table owner, so RLS doesn't hide the row).
  if v_changed = array['template_id'] and old.template_id is not null and new.template_id is null
     and not exists (select 1 from public.form_templates t where t.id = old.template_id) then
    new.updated_at := old.updated_at;
    return new;
  end if;

  if v_changed && array['id', 'workspace_id', 'filled_by', 'template_id', 'source_form_id', 'lineage_id', 'name',
                        'snapshot', 'note', 'created_by', 'created_at', 'started_at', 'submitted_at', 'flag_count',
                        'attached_at']
     and not v_system then
    raise exception 'That can''t be changed.' using errcode = '42501';
  end if;

  if 'client_id' = any (v_changed) then
    if old.client_id is null then
      -- Add to client, or the invite it waited for was accepted.
      if not v_system and not public.is_client_in(old.workspace_id, new.client_id) then
        raise exception 'Pick one of your clients.' using errcode = '42501';
      end if;
      new.version := 1 + coalesce((select max(f.version) from public.client_forms f
        where f.lineage_id = old.lineage_id and f.client_id = new.client_id and f.id <> old.id), 0);
      new.attached_at := now();
      new.pending_invite_id := null;
    elsif new.client_id is null then
      -- Detach (and the Undo of Add to client): a coach-filled form goes back to Library › Forms › Filled under the
      -- person's name, at any time (a form added to the wrong person can always be moved).
      if old.filled_by <> 'coach' or coalesce(new.person_name, old.person_name) is null or (not v_system and not v_coach) then
        raise exception 'Only a form you filled in can go back to Filled.' using errcode = '22023';
      end if;
      new.person_name := coalesce(new.person_name, old.person_name);
      new.version := 1;
      new.attached_at := null;
    else
      raise exception 'This form is already on a client''s page.' using errcode = '22023';
    end if;
  elsif 'version' = any (v_changed) then
    raise exception 'That can''t be changed.' using errcode = '42501';
  end if;

  if 'pending_invite_id' = any (v_changed) and new.pending_invite_id is not null and not v_system
     and (old.client_id is not null or old.filled_by <> 'coach' or not v_coach
          or not exists (select 1 from public.client_invites i
                         where i.id = new.pending_invite_id and i.workspace_id = old.workspace_id and i.accepted_at is null)) then
    raise exception 'Pick an open invite.' using errcode = '22023';
  end if;

  if old.status = 'submitted' then
    if not (v_changed <@ case when old.client_id is null then array['client_id', 'person_name', 'reviewed_at', 'pending_invite_id']
                              when old.filled_by = 'coach' then array['client_id', 'person_name', 'reviewed_at']
                              else array['reviewed_at'] end)
       or (old.reviewed_at is not null and 'reviewed_at' = any (v_changed)) then
      raise exception 'This form is complete and locked. Send it again for a new version.' using errcode = '42501';
    end if;
    if 'reviewed_at' = any (v_changed) then
      if not v_system and not v_coach then
        raise exception 'That can''t be changed.' using errcode = '42501';
      end if;
      new.reviewed_at := now();
    end if;
    new.updated_at := now();
    return new;
  end if;

  if 'reviewed_at' = any (v_changed) then
    raise exception 'That can''t be changed.' using errcode = '42501';
  end if;

  if not v_system then
    if old.filled_by = 'client' and v_uid = old.client_id and not v_coach then
      v_allowed := array['progress', 'status'];
    elsif old.filled_by = 'client' and v_coach then
      v_allowed := array['reminded_at'];
    elsif old.filled_by = 'coach' and v_coach then
      v_allowed := array['progress', 'status', 'person_name', 'client_id', 'pending_invite_id'];
    else
      v_allowed := '{}';
    end if;
    if not (v_changed <@ v_allowed) then
      raise exception 'That can''t be changed.' using errcode = '42501';
    end if;
  end if;

  if 'status' = any (v_changed) then
    if not ((old.status = 'sent' and new.status in ('in_progress', 'submitted'))
            or (old.status = 'in_progress' and new.status = 'submitted')) then
      raise exception 'That can''t be changed.' using errcode = '22023';
    end if;
    if new.status = 'in_progress' then
      new.started_at := now();
    elsif new.status = 'submitted' then
      new.started_at := coalesce(old.started_at, now());
      new.submitted_at := now();
      -- Yes answers to flagged Yes / No questions (the caller filled the form in, so can read its answers).
      new.flag_count := (select count(*)::integer
        from jsonb_path_query(old.snapshot, '$.sections[*].questions[*] ? (@.type == "yesno" && @.flag == true)') q
        join public.client_form_answers a on a.form_id = old.id and a.question_id = q ->> 'id' and a.value -> 'yes' = 'true'::jsonb);
      -- A coach who fills in a form has read it; only a client's submission waits for review.
      new.reviewed_at := case old.filled_by when 'coach' then now() end;
    end if;
  end if;

  if 'reminded_at' = any (v_changed) then
    if old.filled_by <> 'client' or old.status = 'submitted' then
      raise exception 'That can''t be changed.' using errcode = '22023';
    end if;
    if old.reminded_at is not null and old.reminded_at > now() - interval '10 minutes' and not v_system then
      raise exception 'You reminded them a few minutes ago.' using errcode = '22023';
    end if;
    new.reminded_at := now();
  end if;

  if 'person_name' = any (v_changed) and new.client_id is null and new.person_name is null then
    raise exception 'Add the person''s name.' using errcode = '22023';
  end if;

  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.client_forms_before_update() from public, anon, authenticated;
