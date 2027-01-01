-- Thumbs up/down on Sova's answers (plan sova-cost.md section 1g, drawing free-v1 screen 6).
--
-- What is kept, as the drawing's notice says: the kind of answer (a ready-answer intent, or 'ai'), the thumb and the
-- reason the coach picks (thumbs down only), linked to the coach's account and workspace. The coach's question only
-- when they tick "Also share my question with Sovafit" (thumbs down only); it may include client names. Never the
-- answer text, never client data.
--
-- Who can read it: Sovafit admin staff (support or owner, two-step, checked session) through admin_assistant_feedback,
-- and the service role. Not coaches, not clients: the table has row-level security on, no policies and no grants for
-- website users.
-- Who can write it: a coach of the workspace with a secure session (public.is_coach_of), only through
-- assistant_send_feedback: fixed kinds and reasons, the question at most 2000 characters (the assistant's own question
-- cap, packages/shared ASSISTANT_FEEDBACK_QUESTION_MAX), 20 a minute and 200 a day per coach.
-- How long: every row is deleted 30 days after it was sent (pg_cron, daily), or with the coach's account or the
-- workspace (on delete cascade).

create table public.assistant_feedback (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  coach_id uuid not null references auth.users on delete cascade,
  answer_kind text not null
    check (answer_kind in ('who_needs_me', 'client_week', 'which', 'pick_client', 'off', 'where', 'how_to', 'can', 'ai')),
  thumb text not null check (thumb in ('up', 'down')),
  reason text check (reason in ('wrong_answer', 'wrong_client', 'not_what_i_asked')),
  question text check (char_length(question) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint assistant_feedback_down_only check (thumb = 'down' or (reason is null and question is null))
);
create index assistant_feedback_coach_at on public.assistant_feedback (coach_id, created_at);
create index assistant_feedback_at on public.assistant_feedback (created_at);

alter table public.assistant_feedback enable row level security;
revoke all on table public.assistant_feedback from public, anon, authenticated;
grant select, delete on table public.assistant_feedback to service_role;

comment on table public.assistant_feedback is
  'Thumbs on Sova answers: kind, thumb, reason; the question only when shared. Kept 30 days. '
  'Written by assistant_send_feedback, read by admin_assistant_feedback; no direct access for website users.';

create function public.assistant_send_feedback(
  p_workspace uuid, p_kind text, p_thumb text, p_reason text default null, p_question text default null
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_coach uuid := auth.uid();
  v_question text := nullif(btrim(p_question), '');
begin
  if v_coach is null or p_workspace is null or not public.is_coach_of(p_workspace) then
    raise exception 'not_coach' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('who_needs_me', 'client_week', 'which', 'pick_client', 'off', 'where', 'how_to', 'can', 'ai')
    or p_thumb is null or p_thumb not in ('up', 'down')
    or (p_reason is not null and p_reason not in ('wrong_answer', 'wrong_client', 'not_what_i_asked')) then
    raise exception 'bad_feedback' using errcode = '22023';
  end if;
  if p_thumb = 'up' and (p_reason is not null or v_question is not null) then
    raise exception 'bad_feedback' using errcode = '22023';
  end if;
  if char_length(v_question) > 2000 then
    raise exception 'question_too_long' using errcode = '22001';
  end if;

  -- One coach at a time, so two sends can't both take the last slot.
  perform pg_advisory_xact_lock(hashtextextended('assistant_feedback:' || v_coach::text, 0));
  if (select count(*) from public.assistant_feedback f
      where f.coach_id = v_coach and f.created_at > now() - interval '1 minute') >= 20
    or (select count(*) from public.assistant_feedback f
      where f.coach_id = v_coach and f.created_at > now() - interval '1 day') >= 200 then
    raise exception 'rate_limited' using errcode = 'SV429';
  end if;

  insert into public.assistant_feedback (workspace_id, coach_id, answer_kind, thumb, reason, question)
  values (p_workspace, v_coach, p_kind, p_thumb, p_reason, v_question);
end;
$$;

revoke execute on function public.assistant_send_feedback(uuid, text, text, text, text) from public, anon;
grant execute on function public.assistant_send_feedback(uuid, text, text, text, text) to authenticated;

comment on function public.assistant_send_feedback(uuid, text, text, text, text) is
  'A coach''s thumb on a Sova answer (secure coach session of the workspace). 42501 not a coach, 22023 bad values, '
  '22001 question over 2000 characters, SV429 over 20 a minute or 200 a day.';

-- Admin staff (support or owner), newest first.
create function public.admin_assistant_feedback(p_limit integer default 200)
returns table (
  id uuid, created_at timestamptz, workspace_id uuid, coach_id uuid, answer_kind text, thumb text, reason text, question text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_require('support');
  return query
    select f.id, f.created_at, f.workspace_id, f.coach_id, f.answer_kind, f.thumb, f.reason, f.question
    from public.assistant_feedback f
    order by f.created_at desc
    limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

revoke execute on function public.admin_assistant_feedback(integer) from public, anon;
grant execute on function public.admin_assistant_feedback(integer) to authenticated;

comment on function public.admin_assistant_feedback(integer) is
  'Sova answer thumbs for Sovafit admin staff (support or owner, admin_require), newest first.';

-- Runs from pg_cron as the migration owner: rows older than 30 days, 5000 a run (far more than a day's sends).
create function private.assistant_feedback_delete_old() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_deleted integer;
begin
  delete from public.assistant_feedback f
  where f.id in (
    select o.id from public.assistant_feedback o
    where o.created_at < now() - interval '30 days'
    order by o.created_at
    limit 5000);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke execute on function private.assistant_feedback_delete_old() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'assistant-feedback-cleanup';
select cron.schedule('assistant-feedback-cleanup', '37 3 * * *', 'select private.assistant_feedback_delete_old()');
