-- Coaching Plans (plan: sovafit-ops/plans/coaching-plans-feature.md, sections 1, 4, 6): one sales presentation per
-- workspace (packages, features, training options, prices), readable by the workspace's coaches (owner + staff) only.
-- Not shared with clients, never anon. The only write path is save_coaching_presentation(): one atomic save with an
-- optimistic revision check. Limits are repeated in the RPC and will be mirrored in packages/shared/coaching-plans.
--
-- Doc shape taken by the RPC (positions come from array order, ids are made in the browser and stay stable):
--   { presentation: { brand_name, headline, subheading, footer_title, cta_label, contact_text, contact_url, logo_path,
--                     use_coach_photo, accent, currency },
--     packages: [ { id, name, subtitle, icon_key, includes_label, emphasis, features: [ { id, title, description, icon_key } ] } ],
--     options:  [ { id, code, label, people } ],
--     prices:   [ { package_id, option_id, sessions_per_week, price_cents } ] }

-- Text with no control characters or bidi overrides (U+202A-202E, U+2066-2069).
-- Used inline in the checks below as: col !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'

create table public.coaching_presentations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  -- Versions-ready: later 'draft' and a version_of column.
  status text not null default 'active' check (status in ('active', 'archived')),
  -- Optimistic lock: the RPC refuses a save made against an older revision.
  revision integer not null default 1 check (revision >= 1),
  brand_name text not null default '' check (char_length(brand_name) <= 60 and brand_name = btrim(brand_name)
    and brand_name !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  -- Split on " · " in the app; the last segment is drawn in copper italic.
  headline text not null default '' check (char_length(headline) <= 80 and headline = btrim(headline)
    and headline !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  subheading text not null default '' check (char_length(subheading) <= 120 and subheading = btrim(subheading)
    and subheading !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  footer_title text not null default '' check (char_length(footer_title) <= 40 and footer_title = btrim(footer_title)
    and footer_title !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  cta_label text not null default '' check (char_length(cta_label) <= 40 and cta_label = btrim(cta_label)
    and cta_label !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  contact_text text not null default '' check (char_length(contact_text) <= 120 and contact_text = btrim(contact_text)
    and contact_text !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  contact_url text check (contact_url is null or (char_length(contact_url) <= 200
    and contact_url ~ '^(https://|mailto:|tel:)[^[:space:]]+$'
    and contact_url !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]')),
  -- {workspace_id}/{logo id}.{webp|jpg} in the coaching-logos bucket. A replaced logo gets a new id; the old file is deleted.
  logo_path text check (logo_path is null or logo_path ~ ('^' || workspace_id::text
    || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$')),
  use_coach_photo boolean not null default false,
  accent text not null default 'copper' check (accent in ('copper', 'pine', 'cream')),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, id)
);
-- One live presentation per workspace for now; relax when versions/templates arrive.
create unique index coaching_presentations_one_live_idx on public.coaching_presentations (workspace_id)
  where status = 'active' and deleted_at is null;
create index coaching_presentations_created_by_idx on public.coaching_presentations (created_by);

create table public.coaching_packages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  presentation_id uuid not null,
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)
    and name !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  subtitle text not null default '' check (char_length(subtitle) <= 60 and subtitle = btrim(subtitle)
    and subtitle !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  icon_key text not null check (icon_key ~ '^[a-z0-9-]{1,40}$'),
  includes_label text not null default '' check (char_length(includes_label) <= 60 and includes_label = btrim(includes_label)
    and includes_label !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  emphasis text not null default 'quiet' check (emphasis in ('quiet', 'outline', 'glow')),
  -- 0-7: at most 8 packages.
  position smallint not null check (position between 0 and 7),
  unique (workspace_id, id),
  unique (presentation_id, position) deferrable initially deferred,
  foreign key (workspace_id, presentation_id) references public.coaching_presentations (workspace_id, id) on delete cascade
);
create index coaching_packages_workspace_idx on public.coaching_packages (workspace_id);

create table public.coaching_features (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  package_id uuid not null,
  title text not null check (char_length(title) between 1 and 60 and title = btrim(title)
    and title !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  description text not null default '' check (char_length(description) <= 200 and description = btrim(description)
    and description !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  icon_key text not null check (icon_key ~ '^[a-z0-9-]{1,40}$'),
  -- 0-19: at most 20 features per package.
  position smallint not null check (position between 0 and 19),
  unique (workspace_id, id),
  unique (package_id, position) deferrable initially deferred,
  foreign key (workspace_id, package_id) references public.coaching_packages (workspace_id, id) on delete cascade
);
create index coaching_features_workspace_idx on public.coaching_features (workspace_id);

create table public.coaching_training_options (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  presentation_id uuid not null,
  code text not null check (char_length(code) between 1 and 8 and code = btrim(code)
    and code !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  label text not null check (char_length(label) between 1 and 40 and label = btrim(label)
    and label !~ '[\u0001-\u001F\u007F‪-‮⁦-⁩]'),
  people smallint not null default 1 check (people between 1 and 10),
  -- 0-3: at most 4 options.
  position smallint not null check (position between 0 and 3),
  unique (workspace_id, id),
  unique (presentation_id, position) deferrable initially deferred,
  foreign key (workspace_id, presentation_id) references public.coaching_presentations (workspace_id, id) on delete cascade
);
create index coaching_training_options_workspace_idx on public.coaching_training_options (workspace_id);

create table public.coaching_prices (
  workspace_id uuid not null references public.workspaces on delete cascade,
  package_id uuid not null,
  option_id uuid not null,
  sessions_per_week smallint not null check (sessions_per_week between 1 and 7),
  price_cents integer not null check (price_cents between 0 and 10000000),
  primary key (package_id, option_id, sessions_per_week),
  foreign key (workspace_id, package_id) references public.coaching_packages (workspace_id, id) on delete cascade,
  foreign key (workspace_id, option_id) references public.coaching_training_options (workspace_id, id) on delete cascade
);
create index coaching_prices_workspace_idx on public.coaching_prices (workspace_id);
create index coaching_prices_option_idx on public.coaching_prices (option_id);

create function public.coaching_presentations_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger coaching_presentations_before_write before insert or update on public.coaching_presentations
  for each row execute function public.coaching_presentations_before_write();
revoke execute on function public.coaching_presentations_before_write() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Privileges and RLS: coaches (owner + staff) read; nobody writes directly; anon gets nothing.
-- ---------------------------------------------------------------------------------------------------------------
revoke all on table public.coaching_presentations, public.coaching_packages, public.coaching_features,
  public.coaching_training_options, public.coaching_prices from anon, authenticated, service_role;
grant select on public.coaching_presentations, public.coaching_packages, public.coaching_features,
  public.coaching_training_options, public.coaching_prices to authenticated;
grant select, insert, update, delete on public.coaching_presentations, public.coaching_packages, public.coaching_features,
  public.coaching_training_options, public.coaching_prices to service_role;

alter table public.coaching_presentations enable row level security;
alter table public.coaching_packages enable row level security;
alter table public.coaching_features enable row level security;
alter table public.coaching_training_options enable row level security;
alter table public.coaching_prices enable row level security;

create policy coaching_presentations_select on public.coaching_presentations for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coaching_packages_select on public.coaching_packages for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coaching_features_select on public.coaching_features for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coaching_training_options_select on public.coaching_training_options for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
create policy coaching_prices_select on public.coaching_prices for select to authenticated
  using (workspace_id = any ((select public.my_coach_workspaces())::uuid[]));

-- ---------------------------------------------------------------------------------------------------------------
-- save_coaching_presentation: create (p_expected_revision = 0, no live presentation yet) or replace the workspace's
-- presentation in one transaction. Returns the new revision. Errors: 42501 not a coach of the workspace (or an id that
-- belongs to another workspace), 40001 stale revision (reload and retry), 22023 malformed or over-limit doc, and the
-- table checks (23514) for any value over its limit.
-- ---------------------------------------------------------------------------------------------------------------
create function public.save_coaching_presentation(p_workspace uuid, p_expected_revision integer, p_doc jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_rev integer;
  v_pres jsonb;
  v_pkg_ids uuid[];
  v_feat_ids uuid[];
  v_opt_ids uuid[];
begin
  if not public.is_coach_of(p_workspace) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' or octet_length(p_doc::text) > 65536 then
    raise exception 'invalid document' using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'invalid revision' using errcode = '22023';
  end if;
  if jsonb_typeof(p_doc -> 'presentation') is distinct from 'object'
    or jsonb_typeof(p_doc -> 'packages') is distinct from 'array'
    or jsonb_typeof(p_doc -> 'options') is distinct from 'array'
    or jsonb_typeof(p_doc -> 'prices') is distinct from 'array'
    or jsonb_array_length(p_doc -> 'packages') not between 1 and 8
    or jsonb_array_length(p_doc -> 'options') not between 1 and 4
    or jsonb_array_length(p_doc -> 'prices') > 224 then
    raise exception 'invalid document' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_doc -> 'packages') e
    where jsonb_typeof(e) is distinct from 'object'
      or jsonb_typeof(coalesce(e -> 'features', '[]'::jsonb)) is distinct from 'array'
      or jsonb_array_length(coalesce(e -> 'features', '[]'::jsonb)) > 20)
    or exists (select 1 from jsonb_array_elements(p_doc -> 'options') e where jsonb_typeof(e) is distinct from 'object')
    or exists (select 1 from jsonb_array_elements(p_doc -> 'prices') e where jsonb_typeof(e) is distinct from 'object') then
    raise exception 'invalid document' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_doc -> 'packages') pk,
      jsonb_array_elements(coalesce(pk -> 'features', '[]'::jsonb)) f where jsonb_typeof(f) is distinct from 'object') then
    raise exception 'invalid document' using errcode = '22023';
  end if;
  v_pres := p_doc -> 'presentation';

  select array_agg((e ->> 'id')::uuid) into v_pkg_ids from jsonb_array_elements(p_doc -> 'packages') e;
  select array_agg((f ->> 'id')::uuid) into v_feat_ids from jsonb_array_elements(p_doc -> 'packages') pk,
    jsonb_array_elements(coalesce(pk -> 'features', '[]'::jsonb)) f;
  select array_agg((e ->> 'id')::uuid) into v_opt_ids from jsonb_array_elements(p_doc -> 'options') e;
  if v_pkg_ids is null or v_opt_ids is null or null = any (v_pkg_ids) or null = any (v_opt_ids)
    or null = any (coalesce(v_feat_ids, '{}')) then
    raise exception 'every row needs an id' using errcode = '22023';
  end if;
  v_feat_ids := coalesce(v_feat_ids, '{}');
  if (select count(distinct x) from unnest(v_pkg_ids) x) <> cardinality(v_pkg_ids)
    or (select count(distinct x) from unnest(v_feat_ids) x) <> cardinality(v_feat_ids)
    or (select count(distinct x) from unnest(v_opt_ids) x) <> cardinality(v_opt_ids) then
    raise exception 'duplicate ids' using errcode = '22023';
  end if;
  -- Every price points at a package and an option of this document.
  if exists (select 1 from jsonb_array_elements(p_doc -> 'prices') pr
    where (pr ->> 'package_id')::uuid is null or (pr ->> 'option_id')::uuid is null
      or not ((pr ->> 'package_id')::uuid = any (v_pkg_ids)) or not ((pr ->> 'option_id')::uuid = any (v_opt_ids))) then
    raise exception 'a price points outside the document' using errcode = '22023';
  end if;

  -- Lock the live presentation (if any), then check the revision.
  select id, revision into v_id, v_rev from public.coaching_presentations
  where workspace_id = p_workspace and status = 'active' and deleted_at is null for update;
  if v_id is null then
    if p_expected_revision <> 0 then
      raise exception 'stale revision' using errcode = '40001';
    end if;
    v_id := gen_random_uuid();
    insert into public.coaching_presentations (id, workspace_id, created_by) values (v_id, p_workspace, auth.uid());
    v_rev := 0;
  elsif v_rev <> p_expected_revision then
    raise exception 'stale revision' using errcode = '40001';
  end if;

  -- An incoming id must be new or already belong to this presentation; never another workspace's row.
  if exists (select 1 from public.coaching_packages where id = any (v_pkg_ids)
      and (workspace_id <> p_workspace or presentation_id <> v_id))
    or exists (select 1 from public.coaching_training_options where id = any (v_opt_ids)
      and (workspace_id <> p_workspace or presentation_id <> v_id))
    or exists (select 1 from public.coaching_features where id = any (v_feat_ids) and workspace_id <> p_workspace) then
    raise exception 'id belongs to another workspace' using errcode = '42501';
  end if;

  update public.coaching_presentations set
    revision = v_rev + 1,
    brand_name = coalesce(v_pres ->> 'brand_name', ''),
    headline = coalesce(v_pres ->> 'headline', ''),
    subheading = coalesce(v_pres ->> 'subheading', ''),
    footer_title = coalesce(v_pres ->> 'footer_title', ''),
    cta_label = coalesce(v_pres ->> 'cta_label', ''),
    contact_text = coalesce(v_pres ->> 'contact_text', ''),
    contact_url = nullif(v_pres ->> 'contact_url', ''),
    logo_path = nullif(v_pres ->> 'logo_path', ''),
    use_coach_photo = coalesce((v_pres ->> 'use_coach_photo')::boolean, false),
    accent = coalesce(v_pres ->> 'accent', 'copper'),
    currency = coalesce(v_pres ->> 'currency', 'USD')
  where id = v_id;

  delete from public.coaching_prices where workspace_id = p_workspace
    and package_id in (select id from public.coaching_packages where presentation_id = v_id);

  insert into public.coaching_training_options (id, workspace_id, presentation_id, code, label, people, position)
  select (e.value ->> 'id')::uuid, p_workspace, v_id, e.value ->> 'code', e.value ->> 'label',
    coalesce((e.value ->> 'people')::smallint, 1), (e.ord - 1)::smallint
  from jsonb_array_elements(p_doc -> 'options') with ordinality e(value, ord)
  on conflict (id) do update set code = excluded.code, label = excluded.label, people = excluded.people,
    position = excluded.position;

  insert into public.coaching_packages (id, workspace_id, presentation_id, name, subtitle, icon_key, includes_label,
    emphasis, position)
  select (e.value ->> 'id')::uuid, p_workspace, v_id, e.value ->> 'name', coalesce(e.value ->> 'subtitle', ''),
    e.value ->> 'icon_key', coalesce(e.value ->> 'includes_label', ''), coalesce(e.value ->> 'emphasis', 'quiet'),
    (e.ord - 1)::smallint
  from jsonb_array_elements(p_doc -> 'packages') with ordinality e(value, ord)
  on conflict (id) do update set name = excluded.name, subtitle = excluded.subtitle, icon_key = excluded.icon_key,
    includes_label = excluded.includes_label, emphasis = excluded.emphasis, position = excluded.position;

  insert into public.coaching_features (id, workspace_id, package_id, title, description, icon_key, position)
  select (f.value ->> 'id')::uuid, p_workspace, (pk.value ->> 'id')::uuid, f.value ->> 'title',
    coalesce(f.value ->> 'description', ''), f.value ->> 'icon_key', (f.ord - 1)::smallint
  from jsonb_array_elements(p_doc -> 'packages') pk(value),
    jsonb_array_elements(coalesce(pk.value -> 'features', '[]'::jsonb)) with ordinality f(value, ord)
  on conflict (id) do update set package_id = excluded.package_id, title = excluded.title,
    description = excluded.description, icon_key = excluded.icon_key, position = excluded.position;

  -- Rows missing from the document are removed (a removed package takes its features and prices with it).
  delete from public.coaching_features where workspace_id = p_workspace and package_id = any (v_pkg_ids)
    and id <> all (v_feat_ids);
  delete from public.coaching_packages where presentation_id = v_id and id <> all (v_pkg_ids);
  delete from public.coaching_training_options where presentation_id = v_id and id <> all (v_opt_ids);

  insert into public.coaching_prices (workspace_id, package_id, option_id, sessions_per_week, price_cents)
  select p_workspace, (pr ->> 'package_id')::uuid, (pr ->> 'option_id')::uuid,
    (pr ->> 'sessions_per_week')::smallint, (pr ->> 'price_cents')::integer
  from jsonb_array_elements(p_doc -> 'prices') pr;

  return v_rev + 1;
end;
$$;
revoke execute on function public.save_coaching_presentation(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_coaching_presentation(uuid, integer, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Storage: coaching-logos (private), {workspace}/{logo id}.{webp|jpg}. Only the workspace's coaches read, upload and
-- delete (no client access, no public URL). False for anything malformed.
-- ---------------------------------------------------------------------------------------------------------------
create function public.can_access_coaching_logo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'
    then public.is_coach_of(split_part(p_name, '/', 1)::uuid)
    else false
  end;
$$;
revoke execute on function public.can_access_coaching_logo(text) from public, anon;
grant execute on function public.can_access_coaching_logo(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coaching-logos', 'coaching-logos', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

create policy coaching_logos_select on storage.objects for select to authenticated
  using (bucket_id = 'coaching-logos' and public.can_access_coaching_logo(name));
create policy coaching_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'coaching-logos' and public.can_access_coaching_logo(name));
create policy coaching_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'coaching-logos' and public.can_access_coaching_logo(name));

-- ---------------------------------------------------------------------------------------------------------------
-- Coach two-step wall (a password-only coach session reaches nothing), like every other workspace table.
-- ---------------------------------------------------------------------------------------------------------------
create policy coach_two_step on public.coaching_presentations as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.coaching_packages as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.coaching_features as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.coaching_training_options as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
create policy coach_two_step on public.coaching_prices as restrictive for all to authenticated
  using (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));
-- The coaching-logos bucket starts with the workspace id, which coach_storage_path_open already covers.

-- ---------------------------------------------------------------------------------------------------------------
-- Deleting a workspace: same as 20261124000100_exercise_override_photos.sql, with coaching-logos added.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.admin_coach_delete_files(p_workspace_id uuid, p_user_ids uuid[] default '{}')
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('client-documents', 'scan-attachments', 'meal-photos', 'community-images', 'message-images',
                        'coach-meal-photos', 'exercise-override-photos', 'coaching-logos')
    and split_part(o.name, '/', 1) = p_workspace_id::text
  union
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id = 'exercise-images'
    and split_part(o.name, '/', 1) = 'custom'
    and split_part(o.name, '/', 2) = p_workspace_id::text
  union
  select f.bucket_id, f.name
  from unnest(coalesce(p_user_ids, '{}')) as u(id)
  cross join lateral public.storage_objects_for_user(u.id) f
  order by 1, 2;
$$;
comment on function public.admin_coach_delete_files(uuid, uuid[]) is
  'Files to remove before deleting a workspace: its folder ({workspace}/...) in the buckets holding workspace files '
  '(including the coach''s own pictures of built-in exercises and the coaching-plans logo), its own exercise photos '
  '(exercise-images/custom/{workspace}/...), and every file of the accounts being deleted.';
revoke execute on function public.admin_coach_delete_files(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_coach_delete_files(uuid, uuid[]) to service_role;
