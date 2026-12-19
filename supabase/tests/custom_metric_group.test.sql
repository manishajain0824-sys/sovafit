begin;
select plan(20);

-- Metric group (20261220200000_custom_metric_group.sql): a client puts a metric they added in Body / Fitness /
-- Heart and sleep / Other and changes it later. Only on their own metric; never another client's, another workspace's
-- or the coach's. RLS is unchanged; the before-write trigger now lets a client change name, archived_at and the group.

select tests.create_user('cmg-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('cmg-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('cmg-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('cmg-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('cmg-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('CMG Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CMG Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Coach made A1', 'length', 'cm', 1, 100) returning id as a1_coach \gset
insert into public.custom_metrics (workspace_id, name, kind, unit_label, min, max)
values (:'ws_a', 'All clients', 'number', '', 1, 100) returning id as all_m \gset

-- ---------- Structure ----------
select col_default_is('public', 'custom_metrics', 'metric_group', 'other', 'a metric goes to Other unless put elsewhere');
select col_not_null('public', 'custom_metrics', 'metric_group', 'metric_group is never null');
select throws_ok(format($$update public.custom_metrics set metric_group = 'arms' where id = %L$$, :'a1_coach'), '23514', null,
  'only the four groups are stored');

-- ---------- A client adds a metric in a group and changes it ----------
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max, metric_group)
  values (%L, %L, 'Bicep', 'length', 'cm', 1, 300, 'body')$$, :'ws_a', :'a1'), 'a client adds a metric in Body');
select is((select metric_group from public.custom_metrics where name = 'Bicep'), 'body', 'stored in Body');
select lives_ok($$insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
  values ((select workspace_id from public.custom_metrics where name = 'Bicep'), auth.uid(), 'Plank', 'number', 's', 0, 600)$$,
  'a client adds a metric without a group');
select is((select metric_group from public.custom_metrics where name = 'Plank'), 'other', 'which goes to Other');
reset role;
select id as a1_own from public.custom_metrics where name = 'Bicep' \gset

select tests.act_as(:'a1');
select lives_ok(format($$update public.custom_metrics set metric_group = 'fitness' where id = %L$$, :'a1_own'),
  'the client changes the group of their own metric');
select is((select metric_group from public.custom_metrics where id = :'a1_own'), 'fitness', 'now in Fitness');
select lives_ok(format($$update public.custom_metrics set name = 'Biceps', metric_group = 'body' where id = %L$$, :'a1_own'),
  'rename and regroup together');
select throws_ok(format($$update public.custom_metrics set metric_group = 'other', max = 400 where id = %L$$, :'a1_own'), '42501', null,
  'a regroup still cannot carry another change');
update public.custom_metrics set metric_group = 'body' where id = :'a1_coach';
reset role;
select is((select metric_group from public.custom_metrics where id = :'a1_coach'), 'other',
  'the client cannot regroup a metric the coach made for them');

-- ---------- Cross-client and cross-workspace (RLS leaves the row untouched) ----------
select tests.act_as(:'a2');
update public.custom_metrics set metric_group = 'heart_sleep' where id = :'a1_own';
reset role;
select is((select metric_group from public.custom_metrics where id = :'a1_own'), 'body', 'another client cannot regroup a1''s metric');
select tests.act_as(:'b1');
update public.custom_metrics set metric_group = 'heart_sleep' where id = :'a1_own';
reset role;
select is((select metric_group from public.custom_metrics where id = :'a1_own'), 'body', 'a client of another workspace cannot regroup it');
select tests.act_as(:'coach_b');
update public.custom_metrics set metric_group = 'heart_sleep' where id = :'a1_own';
reset role;
select is((select metric_group from public.custom_metrics where id = :'a1_own'), 'body', 'another workspace''s coach cannot regroup it');

-- ---------- Whoever made the metric sets its group ----------
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.custom_metrics set metric_group = 'fitness' where id = %L$$, :'a1_own'), '42501', null,
  'the same workspace''s coach cannot regroup a client-made metric');
select lives_ok(format($$update public.custom_metrics set metric_group = 'fitness' where id = %L$$, :'a1_coach'),
  'the coach regroups a metric the coach made');
reset role;
select is((select metric_group from public.custom_metrics where id = :'a1_coach'), 'fitness', 'the coach''s metric is now in Fitness');
select is((select metric_group from public.custom_metrics where id = :'a1_own'), 'body', 'the client''s metric is still in Body');
select tests.act_as(:'a1');
update public.custom_metrics set metric_group = 'heart_sleep' where id = :'all_m';
reset role;
select is((select metric_group from public.custom_metrics where id = :'all_m'), 'other',
  'a client cannot regroup an all-client coach metric');

select * from finish();
rollback;
