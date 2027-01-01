-- Clients can now turn Sova off in the app (20261231230000_assistant_client_switch.sql, released with the website and
-- the phone update), so the admin dashboard may give Sova to real coaches, not only test accounts
-- (private.assistant_client_switch_live, 20261231240000_assistant_access.sql).
--
-- Deploy only after that release is live. Nobody gets Sova from this migration: an admin still adds each coach.
create or replace function private.assistant_client_switch_live() returns boolean
language sql stable set search_path = '' as $$ select true $$;
