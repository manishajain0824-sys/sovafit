-- Internal analytics accounts, answerable without the website's server (coach pages as prebuilt shells, Workers free
-- plan: docs in apps/web/worker.ts). Additive only.
--
-- Until now the coach layout read the ANALYTICS_INTERNAL_EMAILS Worker secret on the server to mark owner, family and
-- test accounts `internal` in PostHog. A page filled in the browser can't read a server secret, so the database answers
-- instead, and only about the caller: public.analytics_internal() says whether the signed-in user's own email is on the
-- list. The list itself is never readable by anyone signed in.
--
-- Stored as SHA-256 hex of the trimmed, lower-cased address (the same hashes the phone app ships:
-- docs/runbooks/analytics.md), never the addresses. An entry also matches its +tag variants, as isInternalEmail does.
-- Kept in step with the secret by the production deploy (.github/workflows/_deploy.yml, "Set web Worker secrets"),
-- through public.replace_analytics_internal_hashes (service role only). Empty table = nobody is internal (as unset).

create table private.analytics_internal_hashes (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$')
);
comment on table private.analytics_internal_hashes is
  'SHA-256 hex of internal analytics accounts'' emails. No client access; read only through public.analytics_internal().';
revoke all on table private.analytics_internal_hashes from public, anon, authenticated, service_role;
alter table private.analytics_internal_hashes enable row level security;

-- Is the caller's own email (from their verified token) an internal account? False when signed out or without an email.
-- Security definer: reads the closed table; answers about the caller only, so it reveals nothing about anyone else.
create function public.analytics_internal() returns boolean
language sql stable security definer set search_path = '' as $$
  with e as (select lower(trim(coalesce(auth.jwt() ->> 'email', ''))) as email)
  select exists (
    select 1
    from e, private.analytics_internal_hashes h
    where e.email <> ''
      and h.hash in (
        encode(sha256(convert_to(e.email, 'UTF8')), 'hex'),
        encode(sha256(convert_to(regexp_replace(e.email, '\+[^@]*@', '@'), 'UTF8')), 'hex')
      )
  );
$$;
revoke execute on function public.analytics_internal() from public, anon, service_role;
grant execute on function public.analytics_internal() to authenticated;

-- Replaces the whole list in one statement (the deploy passes every hash each time). Anything that isn't a hash is
-- refused, so a malformed secret never half-replaces it.
create function public.replace_analytics_internal_hashes(p_hashes text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  kept integer;
begin
  if exists (select 1 from unnest(coalesce(p_hashes, '{}')) h where h is null or h !~ '^[0-9a-f]{64}$') then
    raise exception 'analytics_internal: every entry must be 64 lower-case hex characters' using errcode = '22023';
  end if;
  delete from private.analytics_internal_hashes where true;
  insert into private.analytics_internal_hashes (hash) select distinct h from unnest(coalesce(p_hashes, '{}')) h;
  get diagnostics kept = row_count;
  return kept;
end;
$$;
revoke execute on function public.replace_analytics_internal_hashes(text[]) from public, anon, authenticated;
grant execute on function public.replace_analytics_internal_hashes(text[]) to service_role;
