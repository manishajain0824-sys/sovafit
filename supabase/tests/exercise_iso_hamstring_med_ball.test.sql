begin;
select plan(3);

select is(
  (select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' ||
          array_to_string(secondary_muscles, ',') || ' ' || per_side || ' ' || default_rows
   from public.exercises where source = 'builtin' and external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'),
  'time medicine ball hamstrings glutes side 1', 'Isometric Hamstring Hold on Med Ball is built in as a one-row timed hold per side');
select is((select count(*)::int from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball' and workspace_id is null), 1, 'it is shared (no workspace)');

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.exercises where name = 'Isometric Hamstring Hold on Med Ball'), 1, 'a coach sees it');
reset role;

select * from finish();
rollback;
