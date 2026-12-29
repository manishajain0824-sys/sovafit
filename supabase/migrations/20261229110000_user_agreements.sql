-- Who agreed to which version of which text, and when (Terms, Privacy Policy, Refunds, keeping health data).
-- Nothing asks for it yet: the screens stay behind a switch until the lawyer's words and the owner's yes.
--
--   agreement_versions   every version of each text a person may agree to. An unknown one is refused. To add one: a
--                        migration with one insert here, and the same name in packages/shared/src/agreements/versions.ts.
--   user_agreements      one row per person, text and version. Per person, not per coach: there is no workspace in it.
--
-- Who can do what:
--   the person       reads their own rows; adds their own with save_my_agreements. Never edits or deletes one.
--   everyone else    nothing: not the coach, not staff, not another client, not signed out.
--   our server       record_agreements_for, only for an account that has never signed in (one it created a moment ago).
--
-- No coach_two_step policy, on purpose. That rule keeps a coach's CLIENT data behind two-step. These rows are only ever
-- the caller's own, hold no client data, and a new coach agrees on /set-password, before two-step is set up.
-- Paused or removed clients, and people with no coach yet, can still save and read: it isn't coaching data, and the
-- app may ask before it lets them carry on.
-- Account deletion erases the rows (cascade). There are no files.

set local lock_timeout = '5s';

create table public.agreement_versions (
  kind text not null check (kind in ('terms', 'privacy', 'refunds', 'health_data')),
  version text not null check (version ~ '^[a-z0-9][a-z0-9.-]{0,39}$'),
  added_at timestamptz not null default now(),
  primary key (kind, version)
);

create table public.user_agreements (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null,
  version text not null,
  -- When the person ticked: the phone's time if it was sent later, never after recorded_at.
  agreed_at timestamptz not null,
  -- When the server saved it.
  recorded_at timestamptz not null default now(),
  source text not null check (source in ('join', 'existing_client', 'coach_signup', 'coach_invite', 'existing_coach')),
  primary key (user_id, kind, version),
  -- Also stops a version that someone agreed to from being removed or renamed.
  constraint user_agreements_version_fk foreign key (kind, version) references public.agreement_versions (kind, version),
  constraint user_agreements_not_future check (agreed_at <= recorded_at)
);

-- Drafts: the lawyer has not approved the texts.
insert into public.agreement_versions (kind, version) values
  ('terms', 'draft-2026-12-24'),
  ('privacy', 'draft-2026-12-24'),
  ('refunds', 'draft-2026-12-24'),
  ('health_data', 'draft-2026-12-24');

-- ---------- Grants and RLS ----------

-- The server too only reads: rows are added by the functions below, and nothing edits them.
revoke all on table public.agreement_versions, public.user_agreements from public, anon, authenticated, service_role;
grant select on public.user_agreements to authenticated;
grant select on public.agreement_versions, public.user_agreements to service_role;

alter table public.agreement_versions enable row level security;
alter table public.user_agreements enable row level security;

create policy user_agreements_select_own on public.user_agreements for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------- Functions (the only way to write) ----------

-- p_agreements is {"kind": "version", ...}. All or nothing: one unknown kind or version refuses the whole call.
-- A row that is already there stays exactly as it is.
--
-- The time: p_agreed_at is the phone's clock, for a tick made offline and sent later. It is used as given up to 30 days
-- back (a trip without a connection), but not from before that version existed. A later time becomes now. An older one
-- can't be believed (usually a phone with the wrong date), so the server's time is used: the record then says "agreed"
-- later than it was, never earlier, and nobody is stuck on the question because of their clock.
create function private.save_agreements(p_user_id uuid, p_agreements jsonb, p_source text, p_agreed_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_agreements is null or jsonb_typeof(p_agreements) <> 'object' or p_agreements = '{}'::jsonb then
    raise exception 'Nothing to agree to.' using errcode = '22023', hint = 'bad_agreement';
  end if;
  if p_source is null or p_source not in ('join', 'existing_client', 'coach_signup', 'coach_invite', 'existing_coach') then
    raise exception 'Unknown source.' using errcode = '22023', hint = 'bad_source';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_agreements) a
    where not exists (select 1 from public.agreement_versions v where v.kind = a.key and v.version = a.value)
  ) then
    raise exception 'Unknown text or version.' using errcode = '22023', hint = 'unknown_version';
  end if;

  insert into public.user_agreements (user_id, kind, version, agreed_at, recorded_at, source)
  select p_user_id, v.kind, v.version,
    case when p_agreed_at is null or p_agreed_at < now() - interval '30 days' or p_agreed_at < v.added_at then now()
         else least(p_agreed_at, now()) end,
    now(), p_source
  from jsonb_each_text(p_agreements) a
  join public.agreement_versions v on v.kind = a.key and v.version = a.value
  order by v.kind, v.version
  on conflict (user_id, kind, version) do nothing;
end;
$$;
revoke execute on function private.save_agreements(uuid, jsonb, text, timestamptz)
  from public, anon, authenticated, service_role;

-- The signed-in person saves their own agreement. Safe to send twice.
create function public.save_my_agreements(p_agreements jsonb, p_source text, p_agreed_at timestamptz default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  perform private.save_agreements(v_uid, p_agreements, p_source, p_agreed_at);
end;
$$;
revoke execute on function public.save_my_agreements(jsonb, text, timestamptz) from public, anon, service_role;
grant execute on function public.save_my_agreements(jsonb, text, timestamptz) to authenticated;

-- Our server saves what was agreed on the form that made the account (accept-invite; the website's coach sign-up),
-- right after making it. Refused once anyone has signed in to the account: from then on only that person can agree, so
-- no server mistake can put words in an existing person's mouth. Hence also only these two sources. Server time only.
create function public.record_agreements_for(p_user_id uuid, p_agreements jsonb, p_source text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_signed_in timestamptz;
begin
  if p_source is null or p_source not in ('join', 'coach_signup') then
    raise exception 'Only the person can agree here.' using errcode = '42501', hint = 'bad_source';
  end if;
  select u.last_sign_in_at into v_signed_in from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'No such account.' using errcode = '22023', hint = 'no_account';
  end if;
  if v_signed_in is not null then
    raise exception 'Only the person can agree for an account in use.' using errcode = '42501', hint = 'account_in_use';
  end if;
  perform private.save_agreements(p_user_id, p_agreements, p_source, null);
end;
$$;
revoke execute on function public.record_agreements_for(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_agreements_for(uuid, jsonb, text) to service_role;
