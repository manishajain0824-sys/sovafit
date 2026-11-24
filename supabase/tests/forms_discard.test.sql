begin;
select plan(11);

-- Discard a started form (Luca's feedback): the coach's ✕ › "Discard form" deletes a form he is filling in, with its
-- answers. Only while it is not submitted, only in his own workspace; the client can't, nor can another workspace.
-- Policy: client_forms_delete in 20261121011000_forms.sql (no new migration needed).

select tests.create_user('qd-coach-a@t.local', 'Rafa Coach') as coach_a \gset
select tests.create_user('qd-mira@t.local', 'Mira Lund') as mira \gset
select tests.create_user('qd-otto@t.local', 'Otto Vane') as otto \gset
select tests.create_user('qd-coach-b@t.local', 'Coach Bee') as coach_b \gset
select tests.create_workspace('QD Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('QD Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'mira');
select tests.add_client(:'ws_a', :'otto');
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Coach A starts three forms himself: one for Mira, one for a walk-in by name, one for Otto that he completes.
select tests.act_as(:'coach_a');
insert into public.client_forms (workspace_id, filled_by, client_id, template_id) values (:'ws_a', 'coach', :'mira', :'tpl_a')
returning id as f_mira \gset
insert into public.client_forms (workspace_id, filled_by, person_name, template_id) values (:'ws_a', 'coach', 'Kai (trial)', :'tpl_a')
returning id as f_walkin \gset
insert into public.client_forms (workspace_id, filled_by, client_id, template_id) values (:'ws_a', 'coach', :'otto', :'tpl_a')
returning id as f_done \gset
insert into public.client_form_answers (form_id, question_id, value) values
  (:'f_mira', 'pain', '{"yes":true}'), (:'f_walkin', 'pain', '{"yes":false}'), (:'f_done', 'pain', '{"yes":false}');
update public.client_forms set status = 'submitted' where id = :'f_done';

-- Another workspace's coach can't discard it.
select tests.act_as(:'coach_b');
delete from public.client_forms where id in (:'f_mira', :'f_walkin');
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where id in (:'f_mira', :'f_walkin')), 2,
  'a coach of another workspace can''t discard the drafts');

-- The client can't discard a form the coach is filling in for her, nor one for another client.
select tests.act_as(:'mira');
delete from public.client_forms where id = :'f_mira';
delete from public.client_forms where id = :'f_done';
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where id = :'f_mira'), 1, 'the client can''t discard her coach''s draft');
select is((select count(*)::int from public.client_forms where id = :'f_done'), 1, 'nor another client''s form');
select tests.act_as(:'otto');
delete from public.client_forms where id = :'f_mira';
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where id = :'f_mira'), 1, 'nor can another client of the workspace');

-- A submitted form for a client is locked: it can't be discarded.
select tests.act_as(:'coach_a');
delete from public.client_forms where id = :'f_done' and status <> 'submitted';
delete from public.client_forms where id = :'f_done';
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where id = :'f_done'), 1, 'a submitted form can''t be discarded');
select is((select count(*)::int from public.client_form_answers where form_id = :'f_done'), 1, 'and keeps its answers');

-- The coach discards his own drafts; the answers go with them.
select tests.act_as(:'coach_a');
select results_eq(format($$delete from public.client_forms where workspace_id = %L and filled_by = 'coach' and status <> 'submitted' and id = %L returning id$$,
  :'ws_a', :'f_mira'), format($$values (%L::uuid)$$, :'f_mira'), 'the coach discards the draft for his client');
select results_eq(format($$delete from public.client_forms where workspace_id = %L and filled_by = 'coach' and status <> 'submitted' and id = %L returning id$$,
  :'ws_a', :'f_walkin'), format($$values (%L::uuid)$$, :'f_walkin'), 'and the one for a walk-in');
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where id in (:'f_mira', :'f_walkin')), 0, 'both are gone');
select is((select count(*)::int from public.client_form_answers where form_id in (:'f_mira', :'f_walkin')), 0, 'with their answers');
select is((select count(*)::int from public.push_outbox where group_key like 'form_request:%' and user_id = :'mira'), 0,
  'and the client never hears of a coach-filled form');

select * from finish();
rollback;
