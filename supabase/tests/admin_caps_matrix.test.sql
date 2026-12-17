begin;
select plan(16);

-- Who may pass each admin function's gate (admin P3a). Written against the rank check (private.admin_require) and left
-- unchanged by the capability swap, so it proves the swap changes nothing. P3b edits only the money rows.

select tests.create_user('cm-owner@t.local', 'Ola Owner') as owner \gset
select tests.create_user('cm-support@t.local', 'Sue Port') as support \gset
select tests.create_user('cm-readonly@t.local', 'Rae Only') as readonly \gset
select tests.create_user('cm-nobody@t.local', 'No Body') as nobody \gset
select tests.create_user('cm-coach@t.local', 'Ann Coach') as coach \gset
select tests.create_workspace('CM Ann Fit', :'coach') as ws \gset
select tests.create_user('cm-client@t.local', 'Sam Lee') as client \gset
select tests.add_client(:'ws', :'client');
insert into public.admin_users (user_id, role) values (:'owner', 'owner'), (:'support', 'support'), (:'readonly', 'readonly');

-- ord: 1 anon, 2 signed-in non-admin, 3 coach, 4 client, 5 readonly, 6 support, 7 owner (all aal2 with a checked
-- session), 8 owner at aal1, 9 owner with no checked session, 10 owner whose code is older than 10 minutes.
create temp table personas (ord int primary key, uid uuid, aal text, session_id uuid);
insert into personas values
  (1, null, null, null), (2, :'nobody', 'aal2', gen_random_uuid()), (3, :'coach', 'aal2', gen_random_uuid()),
  (4, :'client', 'aal2', gen_random_uuid()), (5, :'readonly', 'aal2', gen_random_uuid()),
  (6, :'support', 'aal2', gen_random_uuid()), (7, :'owner', 'aal2', gen_random_uuid()),
  (8, :'owner', 'aal1', gen_random_uuid()), (9, :'owner', 'aal2', gen_random_uuid()),
  (10, :'owner', 'aal2', gen_random_uuid());
select tests.vouch_admin_session(uid, session_id) from personas where ord between 2 and 10 and ord <> 9;
update public.admin_secure_sessions set code_at = now() - interval '20 minutes'
where session_id = (select session_id from personas where ord = 10);

-- x = no EXECUTE, n = not authorised, s = sign in again, f = fresh code needed, a = passed the gate.
create temp table expected (fn text primary key, codes text not null check (length(codes) = 10));
insert into expected values
  ('public.admin_owner_overview(boolean)', 'xnnnaaansa'),
  ('public.admin_overview()', 'xnnnaaansa'),
  ('public.admin_needs_attention()', 'xnnnaaansa'),
  ('public.admin_health_latest()', 'xnnnaaansa'),
  ('public.admin_coaches()', 'xnnnaaansa'),
  ('public.admin_coach(uuid)', 'xnnnaaansa'),
  ('public.admin_client(uuid)', 'xnnnaaansa'),
  ('public.admin_people()', 'xnnnaaansa'),
  ('public.admin_invite_log(uuid, integer)', 'xnnnaaansa'),
  ('public.admin_push_log(uuid, integer)', 'xnnnaaansa'),
  ('public.admin_billing_coaches()', 'xnnnaaansa'),
  ('public.admin_billing_paused(uuid)', 'xnnnaaansa'),
  ('public.admin_billing_payments(uuid, integer)', 'xnnnaaansa'),
  ('public.admin_billing_events(uuid, text, integer, boolean)', 'xnnnaaansa'),
  ('public.admin_billing_events_export(uuid, text, boolean)', 'xnnnaaansa'),
  ('public.admin_billing_event_types()', 'xnnnaaansa'),
  ('public.admin_audit(integer)', 'xnnnnaansa'),
  ('public.admin_can_invite(uuid, text[])', 'xnnnnaansa'),
  ('public.admin_cancel_invite(uuid)', 'xnnnnaansa'),
  ('public.admin_log_action(text, uuid, jsonb)', 'xnnnnaansa'),
  ('public.admin_log_timeline_view(uuid)', 'xnnnnaansa'),
  ('public.admin_move_client(uuid, uuid, uuid)', 'xnnnnaansa'),
  ('public.admin_remove_client(uuid)', 'xnnnnaansa'),
  ('public.admin_send_test_push(uuid)', 'xnnnnaansa'),
  ('public.admin_view_as_snapshot(uuid)', 'xnnnnaansa'),
  ('public.admin_run_health_check()', 'xnnnnaansa'),
  ('public.admin_list_admins()', 'xnnnnnansa'),
  ('public.admin_coach_delete_preview(uuid)', 'xnnnnnansa'),
  ('public.admin_require_owner()', 'xnnnnnansa'),
  ('public.admin_set_admin(text, admin_role)', 'xnnnnnansf'),
  ('public.admin_remove_admin(uuid)', 'xnnnnnansf'),
  ('public.admin_require_owner_fresh()', 'xnnnnnansf');

-- Calls the function with null arguments as one persona and reports what the gate did. Everything the call did is
-- rolled back. Classified by message: any other error means the call got past the gate.
create function tests.gate(p_fn text, p_uid uuid, p_aal text, p_session uuid) returns text
language plpgsql as $fn$
declare
  v_name text;
  v_args text;
begin
  select p.proname, (select string_agg(format('null::%s', format_type(t, null)), ', ' order by i)
    from unnest(p.proargtypes::oid[]) with ordinality x(t, i))
  into v_name, v_args from pg_proc p where p.oid = p_fn::regprocedure;
  begin
    perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else
      json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal, 'session_id', p_session)::text end, true);
    if p_uid is null then set local role anon; else set local role authenticated; end if;
    execute format('select * from public.%I(%s)', v_name, coalesce(v_args, ''));
    raise exception 'tests: passed';
  exception when others then
    return case
      when sqlerrm = 'admin: not authorised' then 'n'
      when sqlerrm = 'admin: sign in again' then 's'
      when sqlerrm = 'admin: fresh code needed' then 'f'
      when sqlerrm like 'permission denied for function%' then 'x'
      when sqlerrm like 'permission denied%' then '?'
      else 'a' end;
  end;
end;
$fn$;

create temp table actual as
select e.fn, string_agg(tests.gate(e.fn, p.uid, p.aal, p.session_id), '' order by p.ord) as codes
from expected e cross join personas p group by e.fn;

select results_eq('select fn, codes from actual order by fn', 'select fn, codes from expected order by fn',
  'every admin function lets through exactly the same people');
select is((select array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' and p.proname <> 'admin_me'
      and has_function_privilege('authenticated', p.oid, 'execute')),
  (select array_agg(e.fn::regprocedure::text order by e.fn::regprocedure::text) from expected e),
  'the matrix lists every admin function a signed-in user can call');

-- ---------- Service-role-only functions (they trust p_admin_id from the Edge Function) ----------

create function tests.owner_id_gate(p_call text, p_admin uuid) returns text
language plpgsql as $fn$
begin
  begin
    execute format(p_call, p_admin);
    raise exception 'tests: passed';
  exception when others then
    return case when sqlerrm = 'admin: not authorised' then 'n' else 'a' end;
  end;
end;
$fn$;
create temp table by_admin_id (call text);
insert into by_admin_id values
  ('select * from public.admin_coach_email_status(%L, null)'),
  ('select * from public.admin_create_coach(%L, null, null)'),
  ('select * from public.admin_delete_coach(%L, null, null)'),
  ('select * from public.admin_reset_two_step(%L, null, null)');
select is(
  (select string_agg(tests.owner_id_gate(call, p.uid), '' order by p.ord) from personas p where p.ord between 1 and 7),
  'nnnnnna', 'only an owner id passes: ' || split_part(call, '(', 1))
from by_admin_id;
select ok(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'),
  'service role only: ' || p.proname)
from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_coach_email_status',
  'admin_create_coach', 'admin_delete_coach', 'admin_reset_two_step', 'admin_coach_delete_files')
order by p.proname;

-- ---------- Role-dependent results ----------

insert into public.admin_audit_log (admin_id, action) values (:'owner', 'cm.owner'), (:'support', 'cm.support');
select tests.vouch_admin_session(u, tests.session_of(u)) from unnest(array[:'owner', :'support', :'readonly']::uuid[]) u;
select tests.act_as_aal(:'support', 'aal2');
select results_eq($$select distinct action from public.admin_audit() where action like 'cm.%' order by 1$$,
  array['cm.support'], 'support sees only their own activity');
select ok((select email = 'cm-client@t.local' from public.admin_people() where user_id = :'client'),
  'support sees full emails');
reset role;
select tests.act_as_aal(:'owner', 'aal2');
select results_eq($$select distinct action from public.admin_audit() where action like 'cm.%' order by 1$$,
  array['cm.owner', 'cm.support'], 'an owner sees everyone''s activity');
reset role;
select tests.act_as_aal(:'readonly', 'aal2');
select ok((select email <> 'cm-client@t.local' from public.admin_people() where user_id = :'client'),
  'readonly sees masked emails');
reset role;

-- ---------- Re-creating the functions changed nothing about how they run or who may call them ----------

create temp table shape (fn text, runs text, execute_by text, result_md5 text);
insert into shape values
('admin_audit(integer)', 's definer search_path=""', 'authenticated,service_role', '94c47f16279596daea58b7fc0c967e3a'),
  ('admin_billing_coaches()', 's definer search_path=""', 'authenticated,service_role', '8ed5fa530523313c2b0d5cef43270145'),
  ('admin_billing_event_types()', 's definer search_path=""', 'authenticated,service_role', '88857ea306e6664392e54c32d9fe0875'),
  ('admin_billing_events(uuid, text, integer, boolean)', 's definer search_path=""', 'authenticated,service_role', 'f1006d0a8a9cb212a3a0de21e011438b'),
  ('admin_billing_events_export(uuid, text, boolean)', 'v definer search_path=""', 'authenticated,service_role', 'f1006d0a8a9cb212a3a0de21e011438b'),
  ('admin_billing_paused(uuid)', 's definer search_path=""', 'authenticated,service_role', '6d036fb4e41dffa3086295ea5132f310'),
  ('admin_billing_payments(uuid, integer)', 's definer search_path=""', 'authenticated,service_role', '3d2ff8338d29678c5a127c1b07638300'),
  ('admin_can_invite(uuid, text[])', 'v definer search_path=""', 'authenticated,service_role', '84e2c64f38f78ba3ea5c905ab5a2da27'),
  ('admin_cancel_invite(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_client(uuid)', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_coach(uuid)', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_coach_delete_files(uuid, uuid[])', 's definer search_path=""', 'service_role', '32e3ff6a13b8b00fd40daea088450b0f'),
  ('admin_coach_delete_preview(uuid)', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_coach_email_status(uuid, text)', 's definer search_path=""', 'service_role', '1cb251ec0d568de6a929b520c4aed8d1'),
  ('admin_coaches()', 's definer search_path=""', 'authenticated,service_role', 'e986f054a4229c7f09e19348bdbfc02a'),
  ('admin_create_coach(uuid, uuid, text)', 'v definer search_path=""', 'service_role', 'ef7c876f00f3acddd00fa671f52d0b1f'),
  ('admin_delete_coach(uuid, uuid, text)', 'v definer search_path=""', 'service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_health_latest()', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_invite_log(uuid, integer)', 's definer search_path=""', 'authenticated,service_role', '1a38fd4f5f0a3fd937fc304514e6b82f'),
  ('admin_list_admins()', 's definer search_path=""', 'authenticated,service_role', 'b6fe0a9ed9cd73aa950fef30f6d6fa62'),
  ('admin_log_action(text, uuid, jsonb)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_log_timeline_view(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_me()', 's definer search_path=""', 'authenticated,service_role', '063159a225f3306ccb94e3c936704378'),
  ('admin_mfa_clear_failures(uuid)', 'v invoker search_path=""', 'service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_mfa_note_failure(uuid)', 'v invoker search_path=""', 'service_role', '78a4814f9534f1fcc5c04078c5611170'),
  ('admin_mfa_take_attempt(uuid)', 'v invoker search_path=""', 'service_role', '157db7df530023575515d366c9b672e8'),
  ('admin_move_client(uuid, uuid, uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_needs_attention()', 's definer search_path=""', 'authenticated,service_role', '53a8ac93d40c69eb16660bfd9725c9a1'),
  ('admin_overview()', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_owner_overview(boolean)', 's definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_people()', 's definer search_path=""', 'authenticated,service_role', '93ab45a0d6731fbeffc10597920ae0d3'),
  ('admin_push_log(uuid, integer)', 's definer search_path=""', 'authenticated,service_role', '5db2f86fc71d88010ab8edabb115d92a'),
  ('admin_record_code(uuid, uuid)', 'v definer search_path=""', 'service_role', '78a4814f9534f1fcc5c04078c5611170'),
  ('admin_remove_admin(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_remove_client(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_require_owner()', 's definer search_path=""', 'authenticated,service_role', '84e2c64f38f78ba3ea5c905ab5a2da27'),
  ('admin_require_owner_fresh()', 's definer search_path=""', 'authenticated,service_role', '84e2c64f38f78ba3ea5c905ab5a2da27'),
  ('admin_reset_two_step(uuid, uuid, jsonb)', 'v definer search_path=""', 'service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_run_health_check()', 'v definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023'),
  ('admin_send_test_push(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'ef7c876f00f3acddd00fa671f52d0b1f'),
  ('admin_set_admin(text, admin_role)', 'v definer search_path=""', 'authenticated,service_role', 'ef7c876f00f3acddd00fa671f52d0b1f'),
  ('admin_two_step_setup_done(uuid)', 'v definer search_path=""', 'service_role', 'cab8111fd0b710a336c898e539090e34'),
  ('admin_two_step_setup_take(uuid)', 'v definer search_path=""', 'service_role', '84e2c64f38f78ba3ea5c905ab5a2da27'),
  ('admin_view_as_snapshot(uuid)', 'v definer search_path=""', 'authenticated,service_role', 'cd8a1292080b231b3e9a85d440b02023');
select results_eq($$
  select (p.proname || '(' || oidvectortypes(p.proargtypes) || ')') collate "default",
    p.provolatile::text || case when p.prosecdef then ' definer ' else ' invoker ' end
      || coalesce(array_to_string(p.proconfig, ','), '') collate "default",
    (select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
      where has_function_privilege(r, p.oid, 'execute')),
    md5(pg_get_function_result(p.oid))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
  order by p.proname collate "C"$$,
  'select * from shape order by fn collate "C"', 'volatility, security, grants and result types are unchanged');

select * from finish();
rollback;
