-- Public website forms: smaller daily totals again (request access 10, contact and gym plans together 5), so the forms
-- take at most 15 of the day's 100 emails and password resets and invites keep room. Replaces the numbers from
-- 20261229100000_site_form_totals.sql only; create or replace keeps the revoked grants.
set local lock_timeout = '5s';

create or replace function private.site_form_total(p_form text) returns table (key text, cap integer)
language sql immutable set search_path = '' as $$
  select case when p_form = 'access' then 'site_all_access' else 'site_all_other' end,
         case when p_form = 'access' then 10 else 5 end;
$$;
