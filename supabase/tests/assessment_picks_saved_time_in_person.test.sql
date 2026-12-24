begin;
select plan(4);

-- picks_saved_at on an assessment with no client yet: set on a draft, left alone once finished (its row can't change).
-- Migrations 20261224020000_assessment_picks_without_client.sql and 20261224050000_assessment_picks_by_coach.sql.
select tests.create_user('pst-coach@t.local', 'Coach') as coach \gset
select tests.create_workspace('PST Workspace', :'coach') as ws \gset
select tests.create_exercise(null, 'PST Builtin', 'reps') as builtin \gset

select tests.act_as(:'coach');
select public.start_in_person_assessment(:'ws', 'Dani Draft', current_date, null, null, '', array['push_up']) as draft \gset
select public.start_in_person_assessment(:'ws', 'Fia Finished', current_date, null, null, '', array['push_up']) as fin \gset
select public.finish_assessment(:'fin', '[]', null);
select lives_ok(format($$select public.save_assessment_picks(%L, '[]')$$, :'draft'), 'an emptied workout is saved for a draft with no client');
select ok((select picks_saved_at is not null from public.assessments where id = :'draft'), 'with the time');
select lives_ok(format($$select public.save_assessment_picks(%L, '[{"muscle_id":"chest","status":"over","exercise_id":"%s","by_coach":true}]')$$,
  :'fin', :'builtin'), 'a finished one''s picks can still change');
select ok((select picks_saved_at is null and status = 'done' from public.assessments where id = :'fin'), 'and its own row is untouched');
reset role;

select * from finish();
rollback;
