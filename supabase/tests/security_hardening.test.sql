-- Grants hygiene from the security review of 28 Nov 2026 (20261128200100_grants_and_push_claim.sql), plus guards for
-- the community_profiles view. The push-token claim rule (L1) is tested in push_device_secret.test.sql.
begin;
select plan(9);

-- ---------- L3: no TRUNCATE / REFERENCES / TRIGGER / MAINTAIN for the API roles ----------
select is(
  (select count(*)::int from pg_default_acl d, aclexplode(d.defaclacl) a
   where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace and d.defaclobjtype = 'r'
     and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
     and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')),
  0, 'new public tables no longer give anon or authenticated TRUNCATE, REFERENCES, TRIGGER or MAINTAIN');
select is(
  (select array_agg(distinct c.relname::text) from pg_class c, aclexplode(c.relacl) a
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
     and a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN')),
  null, 'no existing public table or view gives anon or authenticated those privileges');

-- A table created the way a migration would (as postgres, with no grants or revokes of its own).
create table public.zz_security_probe (id integer primary key);
select ok(not has_table_privilege('anon', 'public.zz_security_probe', 'truncate')
  and not has_table_privilege('authenticated', 'public.zz_security_probe', 'truncate'), 'a new table: no TRUNCATE');
select ok(not has_table_privilege('anon', 'public.zz_security_probe', 'references')
  and not has_table_privilege('authenticated', 'public.zz_security_probe', 'references'), 'a new table: no REFERENCES');
select ok(not has_table_privilege('anon', 'public.zz_security_probe', 'trigger')
  and not has_table_privilege('authenticated', 'public.zz_security_probe', 'trigger'), 'a new table: no TRIGGER');
select ok(not has_table_privilege('anon', 'public.zz_security_probe', 'maintain')
  and not has_table_privilege('authenticated', 'public.zz_security_probe', 'maintain'), 'a new table: no MAINTAIN');
drop table public.zz_security_probe;

-- ---------- I1: community_profiles stays safe as a security_barrier view ----------
-- The view is owned by postgres (not security_invoker: an invoker view would apply the profiles policy and hide every
-- other client, changing what the community shows). Its WHERE clause is the access check, and that is only safe while
-- can_see_person and is_visible_in_community run as the caller: not SECURITY DEFINER, and with a SET clause, which
-- stops the planner inlining them into the view (inlined, their table reads would run as the view owner).
select ok((select reloptions @> array['security_barrier=true'] from pg_class where oid = 'public.community_profiles'::regclass),
  'community_profiles is a security_barrier view');
select ok((select bool_and(not prosecdef and proconfig is not null) from pg_proc
   where oid in ('public.can_see_person(uuid)'::regprocedure, 'public.is_visible_in_community(uuid)'::regprocedure)),
  'its access check runs as the caller and is never inlined');
select ok(not has_table_privilege('anon', 'public.community_profiles', 'select')
  and not has_table_privilege('authenticated', 'public.community_profiles', 'insert,update,delete'),
  'anon cannot read it and nobody can write through it');

select * from finish();
rollback;
