-- Nutrition N3 PR5: a coach's per-client edits of the six hint / praise lines (wording B, owner 13 Dec 2026).
-- Additive only: one new table and one function. Nothing existing changes. The switches ("Show week hints",
-- "Positive messages") already live on nutrition_week_plans (20261213100000).
--
--   nutrition_feedback_wording   one row per (workspace, client): lines jsonb = { "<key>": { "title", "body" } } for any
--                                of praise_day, praise_week, over_lose, under_lose, over_gain, under_gain. A missing
--                                key = the built-in wording B. No row = all built-in.
--
-- Access (same shape as nutrition_week_plans)
--   coach of the workspace   reads their clients' rows; writes only through save_nutrition_wording, for a current client,
--                            after two-step, not while the client is paused.
--   client                   reads their own row while a client of the workspace. Never writes.
--   everyone else            nothing. No insert / update / delete grant to signed-in users.
--
-- The banned words (packages/shared/src/food/day-feedback.ts BANNED_WORDS) are checked here too, so a coach cannot save
-- a line the shared code would refuse; wording-db-parity.test.ts keeps the two lists equal.

set local lock_timeout = '5s';

create table public.nutrition_feedback_wording (
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  lines jsonb not null check (jsonb_typeof(lines) = 'object' and pg_column_size(lines) <= 4096),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null,
  primary key (workspace_id, client_id),
  -- The wording goes with the client's base goal, like the plans do.
  constraint nutrition_feedback_wording_base_fk foreign key (workspace_id, client_id)
    references public.nutrition_targets (workspace_id, client_id) on delete cascade
);

-- Save the client's wording: p_lines = { key: { title, body } } (keys not listed use wording B; {} clears the edits).
-- Refuses: 42501 not this coach's current client / two-step / unknown caller; PT429 client paused; 55000 no base goal;
-- 22023 bad input (hint bad_lines / bad_key / bad_line / line_long / banned_word).
create function public.save_nutrition_wording(p_workspace_id uuid, p_client_id uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_key text;
  v_val jsonb;
  v_title text;
  v_body text;
  v_clean jsonb := '{}'::jsonb;
  -- Mirrors BANNED_WORDS (whole words, any case).
  v_banned text[] := array['fast', 'fasting', 'skip', 'skipping', 'skipped', 'cheat', 'cheating', 'burn off', 'earn',
    'make up for', 'making up for', 'compensate', 'compensating', 'punish', 'punishment', 'bad day', 'guilt', 'guilty',
    'restrict', 'restricting', 'restriction', 'detox', 'cleanse', 'starve', 'starving', 'be good', 'diet'];
  v_word text;
  v_text text;
begin
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot edit the wording for this client.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their wording.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'object' or pg_column_size(p_lines) > 4096 then
    raise exception 'The wording is not valid.' using errcode = '22023', hint = 'bad_lines';
  end if;

  for v_key, v_val in select * from jsonb_each(p_lines) loop
    if v_key not in ('praise_day', 'praise_week', 'over_lose', 'under_lose', 'over_gain', 'under_gain') then
      raise exception 'Unknown line %.', v_key using errcode = '22023', hint = 'bad_key';
    end if;
    if jsonb_typeof(v_val) <> 'object' or jsonb_typeof(v_val -> 'title') is distinct from 'string'
       or jsonb_typeof(v_val -> 'body') is distinct from 'string' then
      raise exception 'Each line needs a title and a text.' using errcode = '22023', hint = 'bad_line';
    end if;
    -- Same set as trimLine() in day-feedback.ts: space, tab, CR, LF, FF, VT.
    v_title := regexp_replace(v_val ->> 'title', '^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$', '', 'g');
    v_body := regexp_replace(v_val ->> 'body', '^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$', '', 'g');
    if v_title = '' or v_body = '' then
      raise exception 'Each line needs a title and a text.' using errcode = '22023', hint = 'bad_line';
    end if;
    if char_length(v_title) > 60 or char_length(v_body) > 280 then
      raise exception 'That line is too long.' using errcode = '22023', hint = 'line_long';
    end if;
    v_text := lower(replace(v_title || ' ' || v_body, '’', ''''));
    foreach v_word in array v_banned loop
      if v_text ~ ('(^|[^a-z])' || replace(v_word, ' ', '\s+') || '($|[^a-z])') then
        raise exception 'Please do not use "%".', v_word using errcode = '22023', hint = 'banned_word';
      end if;
    end loop;
    v_clean := v_clean || jsonb_build_object(v_key, jsonb_build_object('title', v_title, 'body', v_body));
  end loop;

  -- The same lock as every goal change (N1) so the base goal cannot disappear under this write.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client_id::text, 0));
  if not exists (select 1 from public.nutrition_targets t where t.workspace_id = p_workspace_id and t.client_id = p_client_id) then
    raise exception 'Set the client''s daily goal first.' using errcode = '55000', hint = 'no_base_goal';
  end if;

  if v_clean = '{}'::jsonb then
    delete from public.nutrition_feedback_wording where workspace_id = p_workspace_id and client_id = p_client_id;
  else
    insert into public.nutrition_feedback_wording (workspace_id, client_id, lines, updated_by)
    values (p_workspace_id, p_client_id, v_clean, v_uid)
    on conflict (workspace_id, client_id) do update
      set lines = excluded.lines, updated_at = now(), updated_by = excluded.updated_by;
  end if;
end;
$$;

revoke all on table public.nutrition_feedback_wording from public, anon, authenticated;
grant select on public.nutrition_feedback_wording to authenticated;
grant select, insert, update, delete on public.nutrition_feedback_wording to service_role;

revoke execute on function public.save_nutrition_wording(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_nutrition_wording(uuid, uuid, jsonb) to authenticated;

alter table public.nutrition_feedback_wording enable row level security;

create policy nutrition_feedback_wording_select on public.nutrition_feedback_wording for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])));
create policy coach_two_step on public.nutrition_feedback_wording as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
