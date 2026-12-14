begin;
select plan(25);

create function tests.nfw_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
-- Saves p_lines for (ws, client) as the current role: 'ok' or '<sqlstate>:<hint>'.
create function tests.nfw(p_ws uuid, p_client uuid, p_lines text) returns text language sql as $$
  select tests.nfw_err(format('select public.save_nutrition_wording(%L, %L, %L::jsonb)', p_ws, p_client, p_lines));
$$;
grant execute on function tests.nfw_err(text), tests.nfw(uuid, uuid, text) to anon, authenticated;

select tests.create_user('nfw-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('nfw-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('nfw-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('nfw-a3@t.local', 'Client A3 no goal') as a3 \gset
select tests.create_user('nfw-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('nfw-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('NFW Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('NFW Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
insert into public.nutrition_targets (workspace_id, client_id, calories, protein_g, carbs_g, fat_g) values
  (:'ws_a', :'a1', 2000, 150, 200, 67), (:'ws_a', :'a2', 2000, 150, 200, 67), (:'ws_b', :'b1', 2000, 150, 200, 67);

\set good '{"under_lose":{"title":"Steady week","body":"About {kcal} kcal under across {days}."}}'

-- Structure
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.nutrition_feedback_wording'::regclass), 'RLS is enabled');
select ok(not has_table_privilege('anon', 'public.nutrition_feedback_wording', 'select'), 'anon cannot read');
select ok(not has_table_privilege('authenticated', 'public.nutrition_feedback_wording', 'insert')
  and not has_table_privilege('authenticated', 'public.nutrition_feedback_wording', 'update')
  and not has_table_privilege('authenticated', 'public.nutrition_feedback_wording', 'delete'),
  'signed-in users have no write privilege');
select ok(not has_function_privilege('anon', 'public.save_nutrition_wording(uuid, uuid, jsonb)', 'execute'), 'anon cannot run the save');

-- The coach saves
select tests.act_as(:'coach_a');
select is(tests.nfw(:'ws_a', :'a1', :'good'), 'ok', 'coach saves a valid line');
select is((select lines -> 'under_lose' ->> 'title' from public.nutrition_feedback_wording where client_id = :'a1'), 'Steady week', 'the line is stored');
select is(tests.nfw(:'ws_a', :'a1', '{"under_lose":{"title":"  Calm  ","body":" Fine. "}}'), 'ok', 'saving again replaces the row');
select is((select lines -> 'under_lose' ->> 'title' from public.nutrition_feedback_wording where client_id = :'a1'), 'Calm', 'the stored text is trimmed');
select is((select count(*)::int from public.nutrition_feedback_wording where client_id = :'a1'), 1, 'one row per client');

-- Refusals
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"Skip dessert","body":"ok"}}'), '22023:banned_word', 'a banned word in the title is refused');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"Fine","body":"You can earn a treat."}}'), '22023:banned_word', 'a banned word in the text is refused');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"Fine","body":"Do not MAKE  UP FOR it."}}'), '22023:banned_word', 'case and spacing do not hide a banned phrase');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"Dietitian note","body":"Steady and fast-moving? no"}}'), '22023:banned_word', 'fast as a whole word is refused (fast-moving)');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"Breakfast","body":"Learner friendly, steady."}}'), 'ok', 'words that only contain a banned word are fine');
select is(tests.nfw(:'ws_a', :'a1', '{"nope":{"title":"a","body":"b"}}'), '22023:bad_key', 'an unknown key is refused');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"","body":"b"}}'), '22023:bad_line', 'an empty title is refused');
select is(tests.nfw(:'ws_a', :'a1', '{"over_lose":{"title":"a","body":"' || repeat('x', 281) || '"}}'), '22023:line_long', 'a text over 280 is refused');
select is(tests.nfw(:'ws_a', :'a3', :'good'), '55000:no_base_goal', 'no base goal, no wording');
select is(tests.nfw(:'ws_b', :'b1', :'good'), '42501:', 'a coach cannot write for another workspace''s client');
select is(tests.nfw(:'ws_a', :'b1', :'good'), '42501:', 'a coach cannot write for a client outside their workspace');

-- Clear
select is(tests.nfw(:'ws_a', :'a1', '{}'), 'ok', 'an empty object clears the edits');
select is((select count(*)::int from public.nutrition_feedback_wording where client_id = :'a1'), 0, 'the row is gone');

-- Clients: read own, write nothing
reset role;
insert into public.nutrition_feedback_wording (workspace_id, client_id, lines) values (:'ws_a', :'a2', :'good'::jsonb);
select tests.act_as(:'a2');
select is(tests.nfw(:'ws_a', :'a2', :'good'), '42501:', 'a client cannot save wording, not even their own');
select is((select count(*)::int from public.nutrition_feedback_wording), 1, 'a client reads their own row only');
select tests.act_as(:'a1');
select is((select count(*)::int from public.nutrition_feedback_wording), 0, 'another client reads none of it');

select * from finish();
rollback;
