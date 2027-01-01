-- A coach's shared question never names a client who switched the assistant off.
--
-- assistant_send_feedback as in 20261231290000, plus one rule: when the question holds any part of the name of a client
-- of this workspace whose own switch is off (20261231230000), the question is left out. The thumb and the reason are
-- still kept, and the coach gets no error: the website does not offer to share such a question, so this is for a switch
-- turned off a moment ago, an old tab or a direct call. Same rule as namesAnyOf in packages/shared
-- (assistant/client-switch.ts): whole words, no accents, upper or lower case, "Mayas" too; one-letter names don't count.
-- Nothing is deleted and no grant changes.
set lock_timeout = '5s';

create function private.assistant_names_off_client(p_workspace uuid, p_text text) returns boolean
language sql stable security definer set search_path = '' as $$
  with said as (
    select pg_catalog.regexp_replace(lower(pg_catalog.regexp_replace(translate(normalize(p_text, NFD), '‘’', ''''''), '[\u0300-\u036f]', '', 'g')), '\s+', ' ', 'g') as whole
  ), off as (
    select btrim(pg_catalog.regexp_replace(lower(pg_catalog.regexp_replace(translate(normalize(concat_ws(' ', p.first_name, p.last_name), NFD), '‘’', ''''''), '[\u0300-\u036f]', '', 'g')), '\s+', ' ', 'g')) as name
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = p_workspace and m.role = 'client' and not private.assistant_allows(p_workspace, m.user_id)
  ), words as (
    select w from said, pg_catalog.regexp_split_to_table(said.whole, '[^[:alnum:]]+') as w
  )
  select exists (
    select 1 from off, pg_catalog.regexp_split_to_table(off.name, '[^[:alnum:]]+') as n
    where char_length(n) > 1 and exists (select 1 from words where words.w in (n, n || 's'))
  ) or exists (
    -- A full name, or one in a script that is written without spaces, counts anywhere in the text.
    select 1 from off, said where off.name ~ '[^ -~]| ' and strpos(said.whole, off.name) > 0
  );
$$;
revoke execute on function private.assistant_names_off_client(uuid, text) from public, anon, authenticated, service_role;
comment on function private.assistant_names_off_client(uuid, text) is
  'Does the text hold any part of the name of a client of the workspace who switched the assistant off? For assistant_send_feedback only.';

create or replace function public.assistant_send_feedback(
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
  if v_question is not null and private.assistant_names_off_client(p_workspace, v_question) then
    v_question := null;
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

comment on function public.assistant_send_feedback(uuid, text, text, text, text) is
  'A coach''s thumb on a Sova answer (secure coach session of the workspace). 42501 not a coach, 22023 bad values, '
  '22001 question over 2000 characters, SV429 over 20 a minute or 200 a day. A question naming a client who switched '
  'the assistant off is left out.';
