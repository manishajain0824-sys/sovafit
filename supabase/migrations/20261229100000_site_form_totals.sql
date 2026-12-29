-- Public website forms: smaller daily totals (request access 20, contact and gym plans together 10), so the forms
-- take at most 30 of the day's email allowance. Replaces the numbers from 20261130030000_site_form_quota.sql only;
-- create or replace keeps that file's revoked grants.
set local lock_timeout = '5s';

create or replace function private.site_form_total(p_form text) returns table (key text, cap integer)
language sql immutable set search_path = '' as $$
  select case when p_form = 'access' then 'site_all_access' else 'site_all_other' end,
         case when p_form = 'access' then 20 else 10 end;
$$;
