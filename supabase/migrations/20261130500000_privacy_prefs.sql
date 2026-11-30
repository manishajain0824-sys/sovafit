-- Privacy policy: "Share anonymous usage statistics" can be switched off at any time (DPDP: consent is withdrawable).
-- One row per person (no row = sharing on, as before this switch existed). The coach website and the iPhone app read
-- it at sign-in and stop PostHog for that person; the website's server and the Edge Functions read it (with the
-- caller's own token, through RLS) before sending a server error event. Only the person sees or changes their row:
-- not their coach, not their clients.

create table public.privacy_prefs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  share_usage boolean not null default true,
  updated_at timestamptz not null default now()
);

revoke all on table public.privacy_prefs from public, anon, authenticated, service_role;
grant select on public.privacy_prefs to authenticated;
grant select, insert, update, delete on public.privacy_prefs to service_role;
alter table public.privacy_prefs enable row level security;
create policy privacy_prefs_select_own on public.privacy_prefs
  for select to authenticated using (user_id = (select auth.uid()));

-- The only way a person changes it: for themselves, never for someone else.
create function public.set_share_usage(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_on is null then
    raise exception 'p_on is required' using errcode = '22004';
  end if;
  insert into public.privacy_prefs (user_id, share_usage, updated_at)
  values (v_uid, p_on, now())
  on conflict (user_id) do update set share_usage = excluded.share_usage, updated_at = excluded.updated_at;
end;
$$;
revoke execute on function public.set_share_usage(boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_share_usage(boolean) to authenticated;
