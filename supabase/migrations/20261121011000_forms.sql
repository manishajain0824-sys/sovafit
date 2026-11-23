-- Questionnaires ("Forms", boards QN1–QN8, approved 2026-11-21; coach-filled forms added the same day).
--
-- Tables
--   form_templates       a coach's questionnaire in Library › Forms: a name and a document of sections and questions
--                        (jsonb; shape: FormDoc in packages/shared/src/forms/schema.ts). The website autosaves it.
--                        Every workspace gets the ready-made "Initial client interview" (4 sections, 33 questions).
--   client_forms         one filled-in form: a frozen copy of the template (snapshot), so later template edits never
--                        change it. Either sent to a client to fill in on their phone (filled_by 'client'), or filled
--                        in by the coach himself, e.g. in an in-person meeting (filled_by 'coach'). A coach-filled form
--                        may be unlinked (no client yet: saved under a person's name in Library › Forms) and attached
--                        to the client later ("Add to client"). Status: sent (not started) -> in_progress ->
--                        submitted. Submitted forms are locked; "Send again" makes a new row with the next version.
--   client_form_answers  one answer per question (the shape is FormAnswer in the same file). Saved on every tap while
--                        in progress; locked with the form on submit. Health answers live only here: never in
--                        analytics, push text or error reports.
--
-- Access (plain RLS with is_coach_of / is_client_in; the triggers do the checks RLS can't express)
--   coach of the workspace  manages templates; sends forms to current clients, fills in his own, reminds, attaches an
--                           unlinked form to a current client (or to an open invite, attached when they join), moves a
--                           form he filled in back to Filled at any time (Detach, Undo), deletes a form until it is submitted (an unlinked one at any
--                           time); reads every form and answer in the workspace.
--   the client              reads the forms sent to them while a current client. Coach-filled (in-person) forms and
--                           their answers stay the coach's, even once on the client's page. Writes answers, progress and the submit only on a form sent to
--                           them and only while it is not submitted.
--   everyone else           nothing (other workspaces, other clients, anon). Unlinked forms: the workspace's coaches.
--   after submit            nobody changes a form or an answer (triggers), except the coach's "reviewed" time and the
--                           attach of an unlinked form.
--
-- Notifications
--   client  a push when a form is sent (15 s late, so the coach's Undo can take it back) and on each Remind, only to
--           iPhones on build 11 or later (the form screens ship in build 11; PUSH_MIN_BUILD in the shared catalogue).
--           Never the answers. Coach-filled forms send nothing.
--   coach   Home › Needs attention and the client's Updates show a submitted form until he opens it (reviewed_at),
--           live through Realtime. No email.

-- 1. Templates --------------------------------------------------------------------------------------------------------

-- The outline every stored form document must have (the full shape is checked by the website and the phone): sections
-- and questions with ids and known types, at most 12 sections and 80 questions, and not huge.
create function public.form_doc_ok(p_doc jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_doc) = 'object'
    and p_doc -> 'v' = '1'::jsonb
    and jsonb_typeof(p_doc -> 'sections') = 'array'
    and jsonb_array_length(p_doc -> 'sections') <= 12
    and octet_length(p_doc::text) <= 200000
    and not jsonb_path_exists(p_doc, '$.sections[*] ? (@.id.type() != "string" || @.questions.type() != "array")')
    and jsonb_array_length(jsonb_path_query_array(p_doc, '$.sections[*].questions[*]')) <= 80
    and not jsonb_path_exists(p_doc,
      '$.sections[*].questions[*] ? (@.id.type() != "string" || !(@.type == "single" || @.type == "multi" || @.type == "yesno" || @.type == "rating" || @.type == "slider" || @.type == "text" || @.type == "number"))');
$$;
-- Pure, and called by the tables' check constraints as the caller, so signed-in users may run it.
revoke execute on function public.form_doc_ok(jsonb) from public, anon;
grant execute on function public.form_doc_ok(jsonb) to authenticated, service_role;

create table public.form_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  doc jsonb not null check (public.form_doc_ok(doc)),
  -- The seeded "Initial client interview" (the "Ready-made" tag). The coach can edit or delete it like any other.
  ready_made boolean not null default false,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index form_templates_workspace_idx on public.form_templates (workspace_id, updated_at desc);
create index form_templates_created_by_idx on public.form_templates (created_by);

create trigger form_templates_touch before update on public.form_templates
  for each row execute function public.touch_updated_at();

revoke all on table public.form_templates from anon, authenticated, service_role;
grant select, delete on public.form_templates to authenticated;
grant insert (workspace_id, name, doc) on public.form_templates to authenticated;
grant update (name, doc) on public.form_templates to authenticated;
grant select, insert, update, delete on public.form_templates to service_role;

alter table public.form_templates enable row level security;

create policy form_templates_select on public.form_templates for select to authenticated
  using (public.is_coach_of(workspace_id));
create policy form_templates_insert on public.form_templates for insert to authenticated
  with check (public.is_coach_of(workspace_id));
create policy form_templates_update on public.form_templates for update to authenticated
  using (public.is_coach_of(workspace_id))
  with check (public.is_coach_of(workspace_id));
create policy form_templates_delete on public.form_templates for delete to authenticated
  using (public.is_coach_of(workspace_id));

-- The ready-made interview: the JSON of INITIAL_INTERVIEW in packages/shared/src/forms/ready-made.ts (a test there
-- checks this copy matches it).
create function private.form_ready_made_doc() returns jsonb
language sql immutable set search_path = '' as $fn$
  select $ready${"v":1,"sections":[{"id":"goals","title":"Goals & Motivation","short":"Goals","questions":[{"id":"main_goal","title":"Main goal","type":"single","required":true,"options":[{"id":"lose_fat","label":"Lose fat"},{"id":"build_muscle","label":"Build muscle"},{"id":"get_stronger","label":"Get stronger"},{"id":"get_fitter","label":"Get fitter"},{"id":"move_without_pain","label":"Move without pain"},{"id":"sport","label":"Sport"},{"id":"feel_better","label":"Feel better"}],"other":true},{"id":"other_goals","title":"Other goals","type":"multi","required":false,"options":[{"id":"lose_fat","label":"Lose fat"},{"id":"build_muscle","label":"Build muscle"},{"id":"get_stronger","label":"Get stronger"},{"id":"get_fitter","label":"Get fitter"},{"id":"move_without_pain","label":"Move without pain"},{"id":"sport","label":"Sport"},{"id":"feel_better","label":"Feel better"}],"other":true},{"id":"why","title":"Why does it matter to you?","type":"text","required":false,"short":"Why it matters"},{"id":"in_months","title":"What would you like to see in 3–6 months?","type":"text","required":true,"short":"In 3–6 months"},{"id":"importance","title":"How important is this right now?","type":"rating","required":true,"short":"Importance","minLabel":"Not at all","maxLabel":"Very"},{"id":"confidence","title":"How confident are you?","type":"rating","required":true,"short":"Confidence","minLabel":"Not at all","maxLabel":"Very"}]},{"id":"exercise","title":"Exercise History & Preferences","short":"Exercise","questions":[{"id":"gym_experience","title":"Gym experience","type":"single","required":true,"options":[{"id":"new_to_it","label":"New to it"},{"id":"under_1_year","label":"Under 1 year"},{"id":"1_3_years","label":"1–3 years"},{"id":"3plus_years","label":"3+ years"}]},{"id":"outside_gym","title":"Activities outside the gym","type":"multi","required":false,"options":[{"id":"walking","label":"Walking"},{"id":"running","label":"Running"},{"id":"cycling","label":"Cycling"},{"id":"swimming","label":"Swimming"},{"id":"hiking","label":"Hiking"},{"id":"yoga","label":"Yoga"},{"id":"sports","label":"Sports"},{"id":"pilates","label":"Pilates"}],"other":true,"short":"Outside the gym"},{"id":"styles","title":"Styles you enjoy","type":"multi","required":false,"options":[{"id":"weights","label":"Weights"},{"id":"machines","label":"Machines"},{"id":"classes","label":"Classes"},{"id":"cardio","label":"Cardio"},{"id":"hiit","label":"HIIT"},{"id":"bodyweight","label":"Bodyweight"},{"id":"mobility","label":"Mobility"}],"other":true,"short":"Styles"},{"id":"likes","title":"Exercises you like","type":"text","required":false,"short":"Likes"},{"id":"dislikes","title":"Exercises you dislike","type":"text","required":false,"short":"Dislikes"},{"id":"recent_training","title":"Last 3 months, how often did you train?","type":"single","required":true,"options":[{"id":"rarely","label":"Rarely"},{"id":"1_2_days_a_week","label":"1–2 days a week"},{"id":"3_4_days","label":"3–4 days"},{"id":"5plus_days","label":"5+ days"}],"short":"Last 3 months"}]},{"id":"barriers","title":"Barriers & Expectations","short":"Barriers","questions":[{"id":"past_barriers","title":"What got in the way before?","type":"multi","required":false,"options":[{"id":"time","label":"Time"},{"id":"work","label":"Work"},{"id":"family","label":"Family"},{"id":"motivation","label":"Motivation"},{"id":"injury","label":"Injury"},{"id":"cost","label":"Cost"},{"id":"travel","label":"Travel"},{"id":"not_sure_what_to_do","label":"Not sure what to do"}],"other":true,"short":"What got in the way"},{"id":"days","title":"Days a week you can really train","type":"single","required":true,"options":[{"id":"1","label":"1"},{"id":"2","label":"2"},{"id":"3","label":"3"},{"id":"4","label":"4"},{"id":"5","label":"5"},{"id":"6","label":"6"},{"id":"7","label":"7"}],"short":"Days a week"},{"id":"want_from_coach","title":"What do you want from me?","type":"multi","required":true,"options":[{"id":"a_plan","label":"A plan"},{"id":"technique","label":"Technique"},{"id":"accountability","label":"Accountability"},{"id":"food_help","label":"Food help"},{"id":"motivation","label":"Motivation"},{"id":"learning","label":"Learning"}],"other":true,"short":"Wants from you"},{"id":"coaching_style","title":"Coaching style","type":"single","required":true,"options":[{"id":"gentle","label":"Gentle"},{"id":"balanced","label":"Balanced"},{"id":"push_me_hard","label":"Push me hard"}]},{"id":"check_ins","title":"Check-ins","type":"single","required":false,"options":[{"id":"weekly","label":"Weekly"},{"id":"a_few_times_a_week","label":"A few times a week"},{"id":"only_when_needed","label":"Only when needed"}]}]},{"id":"health","title":"Health & Lifestyle","short":"Health","questions":[{"id":"occupation","title":"Occupation","type":"text","required":false},{"id":"work_activity","title":"Activity at work","type":"single","required":true,"options":[{"id":"mostly_sitting","label":"Mostly sitting"},{"id":"mixed","label":"Mixed"},{"id":"on_my_feet","label":"On my feet"},{"id":"physical_work","label":"Physical work"}]},{"id":"sleep","title":"Sleep per night","type":"slider","required":false,"min":4,"max":12,"step":0.5,"unit":"h","short":"Sleep"},{"id":"sleep_quality","title":"Sleep quality","type":"single","required":false,"options":[{"id":"poor","label":"Poor"},{"id":"fair","label":"Fair"},{"id":"good","label":"Good"},{"id":"great","label":"Great"}]},{"id":"stress","title":"Stress lately","type":"rating","required":false,"short":"Stress","minLabel":"None","maxLabel":"Very high"},{"id":"food_habits","title":"Food habits","type":"multi","required":false,"options":[{"id":"regular_meals","label":"Regular meals"},{"id":"skip_breakfast","label":"Skip breakfast"},{"id":"takeaway_often","label":"Takeaway often"},{"id":"snack_a_lot","label":"Snack a lot"},{"id":"vegetarian_vegan","label":"Vegetarian / vegan"}],"other":true},{"id":"alcohol","title":"Alcohol","type":"single","required":false,"options":[{"id":"none","label":"None"},{"id":"1_3_a_week","label":"1–3 a week"},{"id":"4_7_a_week","label":"4–7 a week"},{"id":"8plus_a_week","label":"8+ a week"}]},{"id":"nicotine","title":"Nicotine","type":"single","required":false,"options":[{"id":"no","label":"No"},{"id":"smoke","label":"Smoke"},{"id":"vape","label":"Vape"},{"id":"quit","label":"Quit"}]},{"id":"medical","title":"Any medical conditions?","type":"yesno","required":true,"flag":true,"short":"Medical conditions"},{"id":"medical_which","title":"Which ones?","type":"multi","required":false,"options":[{"id":"high_blood_pressure","label":"High blood pressure"},{"id":"diabetes","label":"Diabetes"},{"id":"asthma","label":"Asthma"},{"id":"heart","label":"Heart"},{"id":"thyroid","label":"Thyroid"},{"id":"arthritis","label":"Arthritis"}],"other":true,"showIf":{"questionId":"medical","equals":"yes"},"short":"Conditions"},{"id":"medication","title":"Taking any medication?","type":"yesno","required":true,"flag":true,"short":"Medication"},{"id":"medication_which","title":"Which ones?","type":"text","required":false,"showIf":{"questionId":"medication","equals":"yes"},"short":"Which medication"},{"id":"surgeries","title":"Past surgeries or injuries?","type":"yesno","required":true,"short":"Surgeries / injuries"},{"id":"pain","title":"Any pain or limits right now?","type":"yesno","required":true,"flag":true,"short":"Pain or limits now"},{"id":"pain_where","title":"Where?","type":"multi","required":false,"options":[{"id":"neck","label":"Neck"},{"id":"shoulder","label":"Shoulder"},{"id":"back","label":"Back"},{"id":"hip","label":"Hip"},{"id":"knee","label":"Knee"},{"id":"ankle","label":"Ankle"},{"id":"wrist","label":"Wrist"}],"other":true,"showIf":{"questionId":"pain","equals":"yes"},"short":"Where"},{"id":"family_history","title":"Family history","type":"multi","required":false,"options":[{"id":"heart_disease","label":"Heart disease"},{"id":"diabetes","label":"Diabetes"},{"id":"high_blood_pressure","label":"High blood pressure"},{"id":"none","label":"None"}],"other":true}]}]}$ready$::jsonb;
$fn$;
revoke execute on function private.form_ready_made_doc() from public, anon, authenticated, service_role;

create function private.form_seed_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.form_templates (workspace_id, name, doc, ready_made, created_by)
  values (new.id, 'Initial client interview', private.form_ready_made_doc(), true, null);
  return new;
end;
$$;
revoke execute on function private.form_seed_workspace() from public, anon, authenticated, service_role;
create trigger workspaces_seed_forms after insert on public.workspaces
  for each row execute function private.form_seed_workspace();

-- Back-fill: every workspace that exists today gets one too.
insert into public.form_templates (workspace_id, name, doc, ready_made, created_by)
select w.id, 'Initial client interview', private.form_ready_made_doc(), true, null
from public.workspaces w
where not exists (select 1 from public.form_templates t where t.workspace_id = w.id and t.ready_made);

-- 2. Filled-in forms ----------------------------------------------------------------------------------------------------

create table public.client_forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- Null only for a coach-filled form not yet attached to a client (it then has person_name).
  client_id uuid references auth.users on delete cascade,
  person_name text check (person_name is null or (char_length(person_name) between 1 and 80 and person_name = btrim(person_name))),
  filled_by text not null default 'client' check (filled_by in ('client', 'coach')),
  -- Where it came from. The template may be deleted later; the form keeps its copy.
  template_id uuid references public.form_templates on delete set null,
  -- Insert only: "Send again" from an earlier form whose template is gone copies that form instead.
  source_form_id uuid references public.client_forms on delete set null,
  -- Versions count per client within one lineage (the first template it came from).
  lineage_id uuid not null,
  version integer not null check (version between 1 and 1000),
  name text not null check (char_length(name) between 1 and 80),
  snapshot jsonb not null check (public.form_doc_ok(snapshot)),
  note text not null default '' check (char_length(note) <= 500),
  status text not null check (status in ('sent', 'in_progress', 'submitted')),
  -- Sections done (the phone's "2 of 4 sections done"; Continue opens the next one).
  progress integer not null default 0 check (progress between 0 and 12),
  -- Yes answers to flagged questions, counted on submit (QN8 "2 to follow up").
  flag_count integer not null default 0 check (flag_count >= 0),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  reminded_at timestamptz,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  -- When an unlinked coach-filled form was added to a client ("Add to client"; Detach sends it back to Filled).
  attached_at timestamptz,
  -- A coach-filled unlinked form waiting for an invite (QN11): attached to the person when they accept it.
  pending_invite_id uuid references public.client_invites on delete set null,
  updated_at timestamptz not null default now(),
  constraint client_forms_owner check (client_id is not null or (filled_by = 'coach' and person_name is not null)),
  constraint client_forms_submitted check ((status = 'submitted') = (submitted_at is not null))
);
create index client_forms_client_idx on public.client_forms (workspace_id, client_id, created_at desc);
-- One of each version per client (two "Send again" at once: the second gets 23505 and tries the next number).
create unique index client_forms_version_key on public.client_forms (lineage_id, client_id, version) where client_id is not null;
create index client_forms_client_id_idx on public.client_forms (client_id);
create index client_forms_template_idx on public.client_forms (template_id);
create index client_forms_source_idx on public.client_forms (source_form_id);
create index client_forms_created_by_idx on public.client_forms (created_by);
create index client_forms_pending_invite_idx on public.client_forms (pending_invite_id);
create index client_forms_unlinked_idx on public.client_forms (workspace_id, created_at desc) where client_id is null;
create index client_forms_to_review_idx on public.client_forms (workspace_id, submitted_at desc)
  where status = 'submitted' and reviewed_at is null;

-- A new form: copies the template (read with the caller's own RLS, so only a coach of the workspace can) or, for
-- "Send again" without a template, the earlier form. Everything but the choice, the note and the person is set here.
create function public.client_forms_before_insert() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_name text;
  v_doc jsonb;
  v_lineage uuid;
begin
  if new.template_id is not null then
    select t.name, t.doc, t.id into v_name, v_doc, v_lineage
    from public.form_templates t where t.id = new.template_id and t.workspace_id = new.workspace_id;
  elsif new.source_form_id is not null then
    select f.name, f.snapshot, f.lineage_id, f.template_id into v_name, v_doc, v_lineage, new.template_id
    from public.client_forms f where f.id = new.source_form_id and f.workspace_id = new.workspace_id;
  end if;
  if v_doc is null then
    raise exception 'That form is not in your library.' using errcode = '22023';
  end if;
  if new.filled_by = 'client' and (new.client_id is null or new.person_name is not null) then
    raise exception 'A form sent to fill in needs a client.' using errcode = '22023';
  end if;
  if new.client_id is null and new.person_name is null then
    raise exception 'Add the person''s name.' using errcode = '22023';
  end if;
  new.name := v_name;
  new.snapshot := v_doc;
  new.lineage_id := v_lineage;
  -- The next version of this lineage for the client (1 for an unlinked form). The caller is a coach of the
  -- workspace (insert policy), so RLS shows them every earlier one.
  new.version := case when new.client_id is null then 1 else 1 + coalesce((
    select max(f.version) from public.client_forms f where f.lineage_id = v_lineage and f.client_id = new.client_id), 0) end;
  new.status := case new.filled_by when 'client' then 'sent' else 'in_progress' end;
  new.started_at := case new.filled_by when 'coach' then now() end;
  new.progress := 0;
  new.flag_count := 0;
  new.reminded_at := null;
  new.submitted_at := null;
  new.reviewed_at := null;
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.client_forms_before_insert() from public, anon, authenticated;
create trigger client_forms_before_insert before insert on public.client_forms
  for each row execute function public.client_forms_before_insert();

-- Every change after the insert. Which columns may move depends on who is asking and the state:
--   the client (a form sent to them)   progress; status to in_progress / submitted. Nothing once submitted.
--   a coach, a form sent to a client   reminded_at (Remind, at most every 10 minutes, set to now) until submitted;
--                                      reviewed_at once submitted (set once, to now).
--   a coach, a form he fills in        progress; status to submitted (Mark complete); person_name until attached.
--   a coach, an unlinked form          client_id, once, to a current client ("Add to client"), whatever the status;
--                                      pending_invite_id, to an open invite of the workspace (QN11).
--   a coach, a form he filled in       client_id back to null at any time (Detach, Undo), back under a name.
-- No caller (the database owner, the admin tools) is held to the column list, but still to the lock. Neither is an
-- accepted invite attaching its waiting forms (client_forms_attach_invited sets caltracker.form_attach for that).
create function public.client_forms_before_update() returns trigger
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
create trigger client_forms_before_update before update on public.client_forms
  for each row execute function public.client_forms_before_update();

revoke all on table public.client_forms from anon, authenticated, service_role;
grant select, delete on public.client_forms to authenticated;
grant insert (workspace_id, client_id, person_name, filled_by, template_id, source_form_id, note)
  on public.client_forms to authenticated;
grant update (client_id, person_name, progress, status, reminded_at, reviewed_at, pending_invite_id)
  on public.client_forms to authenticated;
grant select, insert, update, delete on public.client_forms to service_role;

alter table public.client_forms enable row level security;

-- The client sees only forms sent to them. What the coach filled in himself (in person) stays his (PO, QN9–QN11).
create policy client_forms_select on public.client_forms for select to authenticated
  using (public.is_coach_of(workspace_id)
    or (client_id = (select auth.uid()) and filled_by = 'client' and public.is_client_in(workspace_id, client_id)));
create policy client_forms_insert on public.client_forms for insert to authenticated
  with check (public.is_coach_of(workspace_id)
    and (client_id is null or public.is_client_in(workspace_id, client_id)));
create policy client_forms_update on public.client_forms for update to authenticated
  using (public.is_coach_of(workspace_id)
    or (client_id = (select auth.uid()) and filled_by = 'client' and public.is_client_in(workspace_id, client_id)))
  with check (public.is_coach_of(workspace_id)
    or (client_id = (select auth.uid()) and filled_by = 'client' and public.is_client_in(workspace_id, client_id)));
-- Undo / Cancel before it is complete; an unlinked form (the coach's own notes) at any time.
create policy client_forms_delete on public.client_forms for delete to authenticated
  using (public.is_coach_of(workspace_id) and (status <> 'submitted' or client_id is null));

-- "Add to client": attach an unlinked form to a current client of the workspace. Runs as the caller (the update's
-- RLS and trigger do the checks); returns false when there is no such unlinked form.
create function public.attach_client_form(p_form uuid, p_client uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.client_forms f set client_id = p_client
  where f.id = p_form and f.client_id is null and public.is_coach_of(f.workspace_id)
  returning f.id into v_id;
  return v_id is not null;
end;
$$;
revoke execute on function public.attach_client_form(uuid, uuid) from public, anon;
grant execute on function public.attach_client_form(uuid, uuid) to authenticated;

-- Detach, and the Undo of "Add to client": a coach-filled form goes back to Library › Forms › Filled. One started on a
-- client's page has no person name yet, so it takes the client's name.
create function public.detach_client_form(p_form uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.client_forms f
  set client_id = null,
      person_name = coalesce(f.person_name, nullif(btrim(left((select p.full_name from public.profiles p where p.id = f.client_id), 80)), ''), 'Client')
  where f.id = p_form and f.client_id is not null and f.filled_by = 'coach' and public.is_coach_of(f.workspace_id)
  returning f.id into v_id;
  return v_id is not null;
end;
$$;
revoke execute on function public.detach_client_form(uuid) from public, anon;
grant execute on function public.detach_client_form(uuid) to authenticated;

-- An accepted invite (accept_invite_for or claim_invites) takes the forms waiting for it (QN11). Security definer:
-- the person joining may not update forms, so the flag tells the update trigger this is the system attaching them.
create function private.client_forms_attach_invited() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('caltracker.form_attach', 'on', true);
  update public.client_forms f set client_id = new.accepted_by
  where f.pending_invite_id = new.id and f.client_id is null and f.workspace_id = new.workspace_id;
  perform set_config('caltracker.form_attach', '', true);
  return null;
end;
$$;
revoke execute on function private.client_forms_attach_invited() from public, anon, authenticated, service_role;
create trigger client_invites_attach_forms
  after update of accepted_at on public.client_invites
  for each row
  when (old.accepted_at is null and new.accepted_at is not null and new.accepted_by is not null)
  execute function private.client_forms_attach_invited();

-- 3. Answers ------------------------------------------------------------------------------------------------------------

create table public.client_form_answers (
  form_id uuid not null references public.client_forms on delete cascade,
  question_id text not null check (question_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  -- Copied from the form by the trigger (never from the caller).
  workspace_id uuid not null references public.workspaces on delete cascade,
  value jsonb not null check (jsonb_typeof(value) = 'object' and octet_length(value::text) <= 4000),
  answered_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (form_id, question_id)
);
create index client_form_answers_workspace_idx on public.client_form_answers (workspace_id);
create index client_form_answers_answered_by_idx on public.client_form_answers (answered_by);

-- Fills the owner columns and checks the writer: the client on a form sent to them, a coach of the workspace on a
-- form he fills in; never once the form is submitted; only questions in the form's own copy. The first answer moves
-- a sent form to in progress. Runs as the caller, so a form they cannot see does not exist for them.
create function public.client_form_answers_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_form public.client_forms%rowtype;
begin
  if tg_op = 'UPDATE' and (new.form_id <> old.form_id or new.question_id <> old.question_id) then
    raise exception 'That can''t be changed.' using errcode = '42501';
  end if;
  -- for share: a submit of the same form waits for this answer (or this answer sees the form submitted and stops).
  select * into v_form from public.client_forms f where f.id = new.form_id for share;
  if v_form.id is null then
    raise exception 'form not found' using errcode = '42501';
  end if;
  if v_form.status = 'submitted' then
    raise exception 'This form is complete and locked.' using errcode = '42501';
  end if;
  if v_uid is not null and not (
    (v_form.filled_by = 'client' and v_uid = v_form.client_id)
    or (v_form.filled_by = 'coach' and public.is_coach_of(v_form.workspace_id))) then
    raise exception 'Only the person filling in this form can answer it.' using errcode = '42501';
  end if;
  if not jsonb_path_exists(v_form.snapshot, '$.sections[*].questions[*] ? (@.id == $id)',
                           jsonb_build_object('id', new.question_id)) then
    raise exception 'That question is not in this form.' using errcode = '22023';
  end if;
  new.workspace_id := v_form.workspace_id;
  new.answered_by := coalesce(v_uid, new.answered_by);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  if v_form.status = 'sent' then
    update public.client_forms f set status = 'in_progress' where f.id = v_form.id and f.status = 'sent';
  end if;
  return new;
end;
$$;
revoke execute on function public.client_form_answers_before_write() from public, anon, authenticated;
create trigger client_form_answers_before_write before insert or update on public.client_form_answers
  for each row execute function public.client_form_answers_before_write();

revoke all on table public.client_form_answers from anon, authenticated, service_role;
-- No delete: clearing an answer saves an empty one; answers go only with their form.
grant select on public.client_form_answers to authenticated;
grant insert (form_id, question_id, value) on public.client_form_answers to authenticated;
-- form_id and question_id too, because PostgREST's upsert (on conflict do update) sets every column it sent; the
-- trigger above refuses any change to either, so only value can really change.
grant update (form_id, question_id, value) on public.client_form_answers to authenticated;
grant select, insert, update, delete on public.client_form_answers to service_role;

alter table public.client_form_answers enable row level security;

-- Whoever can see the form sees its answers (the subquery runs under client_forms' own policies).
create policy client_form_answers_select on public.client_form_answers for select to authenticated
  using (exists (select 1 from public.client_forms f where f.id = form_id));
create policy client_form_answers_insert on public.client_form_answers for insert to authenticated
  with check (exists (
    select 1 from public.client_forms f
    where f.id = form_id and f.status <> 'submitted'
      and ((f.filled_by = 'client' and f.client_id = (select auth.uid()))
        or (f.filled_by = 'coach' and public.is_coach_of(f.workspace_id)))));
create policy client_form_answers_update on public.client_form_answers for update to authenticated
  using (exists (
    select 1 from public.client_forms f
    where f.id = form_id and f.status <> 'submitted'
      and ((f.filled_by = 'client' and f.client_id = (select auth.uid()))
        or (f.filled_by = 'coach' and public.is_coach_of(f.workspace_id)))))
  with check (exists (
    select 1 from public.client_forms f
    where f.id = form_id and f.status <> 'submitted'
      and ((f.filled_by = 'client' and f.client_id = (select auth.uid()))
        or (f.filled_by = 'coach' and public.is_coach_of(f.workspace_id)))));

-- 4. Realtime: the coach's pages hear a submit, the phone hears a new form. Answers are never broadcast. ------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'client_forms') then
    alter publication supabase_realtime add table public.client_forms;
  end if;
end;
$$;

-- 5. Push: "Luca sent you a form" and Remind ------------------------------------------------------------------------

alter table public.push_outbox drop constraint push_outbox_type_check;
alter table public.push_outbox add constraint push_outbox_type_check check (type in (
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'message', 'workout_comment',
  'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'test', 'task_due', 'form_request'
));
alter table public.notification_prefs drop constraint notification_prefs_disabled_check;
alter table public.notification_prefs add constraint notification_prefs_disabled_check check (disabled <@ array[
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'still_training', 'message',
  'workout_comment', 'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'task_due',
  'form_request'
]::text[]);

-- The push data: names, ids and the size only (PushData['form_request'] in packages/shared/src/push/data.ts).
create function private.client_form_push_data(p_form public.client_forms, p_actor uuid, p_reminder boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'actorName', coalesce(private.push_first_name(p_actor), ''),
    'formId', p_form.id,
    -- The ready-made interview's name only: a coach's own form name could say something private ("Post-surgery
    -- check"), so the lock screen gets a generic line for those.
    'name', case when exists (select 1 from public.form_templates t
                              where t.id = p_form.template_id and t.ready_made and t.name = p_form.name) then p_form.name else '' end,
    'minutes', greatest(1, round(jsonb_array_length(jsonb_path_query_array(p_form.snapshot, '$.sections[*].questions[*]')) * 18 / 60.0))::integer,
    'reminder', p_reminder);
$$;
revoke execute on function private.client_form_push_data(public.client_forms, uuid, boolean) from public, anon, authenticated, service_role;

-- Sent: one push, 15 seconds late so the website's Undo (which deletes the form) can take it back first.
create function private.push_on_client_form_sent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
begin
  if new.filled_by <> 'client' or new.client_id is null or v_actor is null or v_actor = new.client_id
     or not private.push_is_coach(new.workspace_id, v_actor) then
    return null;
  end if;
  perform private.push_enqueue(new.client_id, new.workspace_id, 'form_request', 'form_request:' || new.id,
    private.client_form_push_data(new, v_actor, false), interval '15 seconds');
  return null;
end;
$$;
revoke execute on function private.push_on_client_form_sent() from public, anon, authenticated, service_role;
create trigger client_forms_push_sent after insert on public.client_forms
  for each row execute function private.push_on_client_form_sent();

-- Remind: one more push, at once.
create function private.push_on_client_form_reminded() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
begin
  if new.reminded_at is not distinct from old.reminded_at or new.client_id is null or v_actor is null
     or not private.push_is_coach(new.workspace_id, v_actor) then
    return null;
  end if;
  perform private.push_enqueue(new.client_id, new.workspace_id, 'form_request',
    'form_request:' || new.id || ':' || extract(epoch from new.reminded_at)::bigint,
    private.client_form_push_data(new, v_actor, true));
  return null;
end;
$$;
revoke execute on function private.push_on_client_form_reminded() from public, anon, authenticated, service_role;
create trigger client_forms_push_reminded after update of reminded_at on public.client_forms
  for each row execute function private.push_on_client_form_reminded();

-- Undo / Cancel: a push still waiting for this form is dropped.
create function private.push_on_client_form_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_outbox o
  where o.user_id = old.client_id and o.type = 'form_request' and o.sent_at is null
    and (o.group_key = 'form_request:' || old.id or o.group_key like 'form_request:' || old.id || ':%');
  return null;
end;
$$;
revoke execute on function private.push_on_client_form_deleted() from public, anon, authenticated, service_role;
create trigger client_forms_push_deleted after delete on public.client_forms
  for each row when (old.client_id is not null) execute function private.push_on_client_form_deleted();

-- 6. Coach two-step sign-in (PR #204) ---------------------------------------------------------------------------------

-- When the database enforcement of the coach's two-step sign-in is already in, the new tables get its restrictive
-- policy too. Otherwise that migration lists them itself (its catalog test fails until it does).
do $$
declare
  t text;
begin
  if to_regprocedure('public.coach_locked_workspaces()') is not null then
    foreach t in array array['form_templates', 'client_forms', 'client_form_answers'] loop
      execute format(
        'create policy coach_two_step on public.%I as restrictive for all to authenticated '
        'using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[])) '
        'with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))', t);
    end loop;
  end if;
end;
$$;
