-- The public website's forms (sovafit.app: request access, contact, gym plans "notify me") each send one email to
-- support through Resend. Nobody is signed in, so the limits are per visitor address and per email address, plus a
-- daily total that keeps the site from using up the Resend allowance invite emails need (100 a day on the free plan).
-- Reuses the counters from 20261128200000_rate_limits.sql. Keys never hold an address: only SHA-256 hashes.
--
-- Over a limit raises SQLSTATE PT429 with message 'site_form_limit' (HTTP 429 through PostgREST). Only the coach
-- website's server calls this, as the service role (apps/web/src/lib/marketing/quota.ts).

create function private.site_form_key(p_kind text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select 'site_' || p_kind || ':' || encode(pg_catalog.sha256(convert_to(lower(btrim(p_value)), 'UTF8')), 'hex');
$$;
revoke execute on function private.site_form_key(text, text) from public, anon, authenticated, service_role;

-- p_ip: the visitor's address (CF-Connecting-IP), or null when unknown (then only the email and daily limits apply).
-- p_email: the address typed into the form.
create function public.take_site_form_quota(p_ip text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if btrim(coalesce(p_email, '')) = '' then
    raise exception 'email is required' using errcode = '22023';
  end if;
  -- One exception undoes every hit already taken in this call, so a refused form never uses up another allowance.
  if not private.rate_take(private.site_form_key('email', p_email), interval '1 day', 3)
    or (nullif(btrim(coalesce(p_ip, '')), '') is not null and (
      not private.rate_take(private.site_form_key('ip_h', p_ip), interval '1 hour', 5)
      or not private.rate_take(private.site_form_key('ip_d', p_ip), interval '1 day', 20)))
    or not private.rate_take('site_all', interval '1 day', 60) then
    raise exception 'site_form_limit' using errcode = 'PT429',
      detail = 'Too many website messages right now. Try again later or email support@sovafit.app.';
  end if;
end;
$$;
revoke execute on function public.take_site_form_quota(text, text) from public, anon, authenticated;
grant execute on function public.take_site_form_quota(text, text) to service_role;
