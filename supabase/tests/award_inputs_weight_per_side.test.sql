begin;
select plan(3);

-- award_inputs sends each log exercise's weight_per_side (20261211100000), so award-workout's volume doubles per-side loads.
select tests.create_user('wps-coach@t.local', 'Coach') as coach \gset
select tests.create_user('wps-1@t.local', 'Client 1') as c1 \gset
select tests.create_workspace('WPS Workspace', :'coach') as ws \gset
select tests.add_client(:'ws', :'c1');
select tests.create_log(:'ws', :'c1') as l1 \gset

select is(public.award_inputs(:'l1') #> '{logs,0,log_blocks,0,log_exercises,0,weight_per_side}', 'false'::jsonb,
  'a plain exercise sends weight_per_side false');
update public.log_exercises set weight_per_side = true
  where block_id in (select id from public.log_blocks where log_id = :'l1');
select is(public.award_inputs(:'l1') #> '{logs,0,log_blocks,0,log_exercises,0,weight_per_side}', 'true'::jsonb,
  'a weight-per-side exercise sends true');
select ok(not has_function_privilege('authenticated', 'public.award_inputs(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.award_inputs(uuid)', 'execute'), 'still service_role only');

select * from finish();
rollback;
