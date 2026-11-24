begin;
select plan(28);

-- Deleting a form template that was already used (migration 20261124000300_forms_delete_used_template.sql).
-- client_forms.template_id is "on delete set null": the forms keep their own frozen copy, and the update trigger lets
-- that one change through (template_id from a deleted template to null, nothing else), even on a submitted form.
-- Every other protection stays.

-- Fixtures (as postgres): workspace A (coach Nora) with clients Ivy and Otto; workspace B (coach Rafe).
select tests.create_user('dt-coach-a@t.local', 'Nora Vale') as coach_a \gset
select tests.create_user('dt-ivy@t.local', 'Ivy Marsh') as ivy \gset
select tests.create_user('dt-otto@t.local', 'Otto Lind') as otto \gset
select tests.create_user('dt-coach-b@t.local', 'Rafe Doran') as coach_b \gset
select tests.create_workspace('DT Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('DT Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'ivy');
select tests.add_client(:'ws_a', :'otto');

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- The table owner, but with a coach signed in: what the "on delete set null" cascade runs as. Not held to the column
-- grants, so it shows what the trigger itself allows.
create function pg_temp.owner_as(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end;
$$;

select tests.act_as(:'coach_a');
insert into public.form_templates (workspace_id, name, doc) values (:'ws_a', 'Check-in',
  '{"v":1,"sections":[{"id":"s1","title":"Week","questions":[{"id":"q1","title":"How was your week?","type":"text","required":false}]}]}')
returning id as tpl \gset
insert into public.form_templates (workspace_id, name, doc) values (:'ws_a', 'Other',
  '{"v":1,"sections":[{"id":"s1","title":"S","questions":[{"id":"q1","title":"Q","type":"text","required":false}]}]}')
returning id as tpl_other \gset
-- A draft sent to Ivy, one Ivy submitted, and one the coach filled in for Otto and marked complete.
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'ivy', :'tpl') returning id as f_draft \gset
insert into public.client_forms (workspace_id, client_id, template_id) values (:'ws_a', :'ivy', :'tpl') returning id as f_sub \gset
insert into public.client_forms (workspace_id, filled_by, client_id, template_id) values (:'ws_a', 'coach', :'otto', :'tpl')
returning id as f_coach \gset
update public.client_forms set status = 'submitted' where id = :'f_coach';
select tests.act_as(:'ivy');
insert into public.client_form_answers (form_id, question_id, value) values (:'f_sub', 'q1', '{"text":"Good, slept well."}');
update public.client_forms set status = 'submitted' where id = :'f_sub';
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where template_id = :'tpl' and status = 'submitted'), 2, 'fixtures: two submitted forms');
select updated_at as sub_updated from public.client_forms where id = :'f_sub' \gset

-- ---------- Nobody can change template_id directly, not even to null ----------
select ok(not has_column_privilege('authenticated', 'public.client_forms', 'template_id', 'update'),
  'signed-in users have no update right on template_id');
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_draft'), '42501', null,
  'the coach can''t set template_id to null on a draft');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_sub'), '42501', null,
  'or on a submitted form');
select throws_ok(format($$update public.client_forms set template_id = %L where id = %L$$, :'tpl_other', :'f_draft'), '42501', null,
  'or point it at another template');
select tests.act_as(:'ivy');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_draft'), '42501', null,
  'the client can''t set template_id to null');
select tests.act_as(:'coach_b');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_draft'), '42501', null,
  'another workspace''s coach can''t either');
-- The trigger on its own (owner, coach signed in): null is allowed only once the template is really gone.
select pg_temp.owner_as(:'coach_a');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_draft'), '42501', null,
  'trigger: template_id to null while the template still exists is refused (draft)');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_sub'), '42501', null,
  'trigger: and on a submitted form');
select throws_ok(format($$update public.client_forms set template_id = %L where id = %L$$, :'tpl_other', :'f_sub'), '42501', null,
  'trigger: another template is refused');
select pg_temp.owner_as(:'ivy');
select throws_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_draft'), '42501', null,
  'trigger: the client is refused too');
select pg_temp.as_owner();
select is((select count(*)::int from public.client_forms where template_id = :'tpl'), 3, 'all three forms still point at the template');

-- ---------- Only the template's own coaches can delete it ----------
select tests.act_as(:'coach_b');
delete from public.form_templates where id = :'tpl';
select tests.act_as(:'ivy');
delete from public.form_templates where id = :'tpl';
select pg_temp.as_owner();
select is((select count(*)::int from public.form_templates where id = :'tpl'), 1, 'another coach or a client can''t delete it');

-- ---------- The coach deletes the used template ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$delete from public.form_templates where id = %L$$, :'tpl'), 'the coach deletes a template that was used');
select pg_temp.as_owner();
select is((select count(*)::int from public.form_templates where id = :'tpl'), 0, 'the template is gone');
select results_eq(format($$select id, template_id, status, name from public.client_forms where id in (%L, %L, %L) order by id$$,
    :'f_draft', :'f_sub', :'f_coach'),
  format($$select id, null::uuid, status, 'Check-in'::text from (values (%L::uuid, 'sent'::text), (%L::uuid, 'submitted'), (%L::uuid, 'submitted')) v(id, status) order by id$$,
    :'f_draft', :'f_sub', :'f_coach'),
  'the forms stay, with their name and status, template_id null');
select is((select snapshot -> 'sections' -> 0 -> 'questions' -> 0 ->> 'title' from public.client_forms where id = :'f_sub'),
  'How was your week?', 'the submitted form keeps its copy of the questions');
select is((select value ->> 'text' from public.client_form_answers where form_id = :'f_sub' and question_id = 'q1'),
  'Good, slept well.', 'and its answers');
select results_eq(format($$select submitted_at is not null, updated_at = %L::timestamptz, lineage_id = %L::uuid from public.client_forms where id = %L$$,
    :'sub_updated', :'tpl', :'f_sub'),
  $$values (true, true, true)$$, 'nothing else moved (submit time, updated_at, lineage)');

-- ---------- The rest of the lock still holds ----------
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.client_forms set person_name = 'Someone' where id = %L$$, :'f_sub'), '42501', null,
  'a submitted form is still locked for the coach');
select tests.act_as(:'ivy');
select throws_ok(format($$update public.client_forms set progress = 10 where id = %L$$, :'f_sub'), '42501', null,
  'and for the client');
select pg_temp.as_owner();
select throws_ok(format($$update public.client_forms set snapshot = '{"v":1,"sections":[]}' where id = %L$$, :'f_sub'), '42501', null,
  'and for the owner');
select pg_temp.owner_as(:'coach_a');
select throws_ok(format($$update public.client_forms set template_id = %L where id = %L$$, :'tpl_other', :'f_sub'), '42501', null,
  'a template-less submitted form can''t be pointed at another template');
-- The draft can still be filled in and sent.
select tests.act_as(:'ivy');
select lives_ok(format($$insert into public.client_form_answers (form_id, question_id, value) values (%L, 'q1', '{"text":"Busy"}')$$, :'f_draft'),
  'Ivy still answers the draft');
select lives_ok(format($$update public.client_forms set status = 'submitted' where id = %L$$, :'f_draft'), 'and submits it');

-- ---------- Only template_id, and only to null ----------
-- A form whose template_id points at no template, as it does mid-cascade (the constraint is dropped for the test).
select pg_temp.as_owner();
alter table public.client_forms drop constraint client_forms_template_id_fkey;
alter table public.client_forms disable trigger client_forms_before_update;
update public.client_forms set template_id = gen_random_uuid() where id = :'f_coach';
alter table public.client_forms enable trigger client_forms_before_update;
select pg_temp.owner_as(:'coach_a');
select throws_ok(format($$update public.client_forms set template_id = null, person_name = 'Someone' where id = %L$$, :'f_coach'), '42501', null,
  'trigger: a deleted template plus another change is refused');
select throws_ok(format($$update public.client_forms set template_id = %L where id = %L$$, :'tpl_other', :'f_coach'), '42501', null,
  'trigger: a deleted template to another template is refused');
select lives_ok(format($$update public.client_forms set template_id = null where id = %L$$, :'f_coach'),
  'trigger: a deleted template to null alone is allowed');

select * from finish();
rollback;
