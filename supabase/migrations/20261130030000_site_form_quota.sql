-- The public website's forms (sovafit.app: request access, contact, gym plans "notify me") each send one email to
-- support through Resend. Nobody is signed in, so the limits are per visitor and per email address, plus daily totals
-- that keep the site from using up the Resend allowance invite emails need (100 a day on the free plan). Requests for
-- access have their own daily total, so a flood of contact messages can't close sign-up (and the other way round).
-- Reuses the counters from 20261128200000_rate_limits.sql. Keys never hold an address: the website sends the visitor
-- as a salted hash (SITE_FORM_IP_SALT), and every key here is a SHA-256 of what it is given.
--
-- Errors (SQLSTATE PT429, HTTP 429 through PostgREST):
--   site_form_limit  this visitor or email address has sent enough today
--   site_form_busy   a site-wide daily total is used up (the website reports this so it is noticed)
-- Only the coach website's server calls these, as the service role (apps/web/src/lib/marketing/quota.ts).

create function private.site_form_key(p_kind text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select 'site_' || p_kind || ':' || encode(pg_catalog.sha256(convert_to(lower(btrim(p_value)), 'UTF8')), 'hex');
$$;
revoke execute on function private.site_form_key(text, text) from public, anon, authenticated, service_role;

-- The form's daily total: request access 40, contact and gym plans together 30.
create function private.site_form_total(p_form text) returns table (key text, cap integer)
language sql immutable set search_path = '' as $$
  select case when p_form = 'access' then 'site_all_access' else 'site_all_other' end,
         case when p_form = 'access' then 40 else 30 end;
$$;
revoke execute on function private.site_form_total(text) from public, anon, authenticated, service_role;

-- p_form: 'access', 'contact' or 'gym'. p_visitor: the salted hash of the visitor's address, or null when unknown (then
-- only the email and daily limits apply). p_email: the address typed into the form.
create function public.take_site_form_quota(p_form text, p_visitor text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total record;
  v_visitor text := nullif(btrim(coalesce(p_visitor, '')), '');
begin
  if p_form not in ('access', 'contact', 'gym') or btrim(coalesce(p_email, '')) = '' then
    raise exception 'form and email are required' using errcode = '22023';
  end if;
  select * into v_total from private.site_form_total(p_form);
  -- One exception undoes every hit already taken in this call, so a refused form never uses up another allowance.
  if not private.rate_take(private.site_form_key('email', p_email), interval '1 day', 3)
    or (v_visitor is not null and not private.rate_take(private.site_form_key('ip_h', v_visitor), interval '1 hour', 5))
    or (v_visitor is not null and not private.rate_take(private.site_form_key('ip_d', v_visitor), interval '1 day', 20)) then
    raise exception 'site_form_limit' using errcode = 'PT429',
      detail = 'Too many website messages from here today. Email support@sovafit.app instead.';
  end if;
  if not private.rate_take(v_total.key, interval '1 day', v_total.cap) then
    raise exception 'site_form_busy' using errcode = 'PT429',
      detail = 'The website''s daily total for this form is used up.';
  end if;
end;
$$;
revoke execute on function public.take_site_form_quota(text, text, text) from public, anon, authenticated;
grant execute on function public.take_site_form_quota(text, text, text) to service_role;

-- The email did not go out after all (Resend failed): give back what take_site_form_quota took, so a failure doesn't
-- use up the visitor's or the site's allowance. Never below zero.
create function public.give_back_site_form_quota(p_form text, p_visitor text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total record;
  v_visitor text := nullif(btrim(coalesce(p_visitor, '')), '');
begin
  if p_form not in ('access', 'contact', 'gym') or btrim(coalesce(p_email, '')) = '' then
    raise exception 'form and email are required' using errcode = '22023';
  end if;
  select * into v_total from private.site_form_total(p_form);
  -- Only a send that was counted today gives its other hits back.
  if private.rate_give_back(private.site_form_key('email', p_email), interval '1 day') then
    if v_visitor is not null then
      perform private.rate_give_back(private.site_form_key('ip_h', v_visitor), interval '1 hour');
      perform private.rate_give_back(private.site_form_key('ip_d', v_visitor), interval '1 day');
    end if;
    perform private.rate_give_back(v_total.key, interval '1 day');
  end if;
end;
$$;
revoke execute on function public.give_back_site_form_quota(text, text, text) from public, anon, authenticated;
grant execute on function public.give_back_site_form_quota(text, text, text) to service_role;
