-- Shared barcodes: a person who types a food in after a scan may share it, and everyone who scans that barcode later finds
-- it, "added by the community" (the owner's five rules, 30 Dec 2026).
--
-- A shared food is a row of foods with kind 'community': the name, the numbers and the barcode, nothing else. No workspace,
-- owner, author, brand or serving, and dates cut to the day, so no reader can tell who added it. It is a copy: the writer's own
-- custom food is saved as before by save_custom_food, which does not change.
--
-- A food that fails a check waits in private.community_food_submissions and nobody but the Sovafit team reads it. Three
-- different people reporting a shared food hides it. Both wait in one queue for admin_users with support or above; the queue
-- never says who wrote or reported a food. The checks are the same as packages/shared/src/nutrition/community-food.ts; this
-- copy decides, and supabase/tests/community_foods.test.sql holds the cases both must pass.
--
-- Accounts: a deleted account takes its waiting foods and its reports with it. Foods already shared hold no link to anyone
-- and stay.
--
-- Additive: one more foods.kind, three private tables, seven functions, one trigger; foods_select lets community foods
-- through; add_meal_items, save_recipe, meal_plan_build_item and recipe_food_names accept the new kind (patched in place, so
-- this does not undo another change to them). Older apps never look for community foods, so nothing changes for them.
-- Deploy before the app change that calls it.
-- Free tier ($0): about 0.5 KB a food, text only; no bucket, cron job or edge function.

set local lock_timeout = '5s';

-- ---- The new kind ------------------------------------------------------------------------------------------------

alter table public.foods drop constraint foods_kind_check;
alter table public.foods add constraint foods_kind_check check (kind in ('usda', 'off', 'custom', 'ref', 'community'));
alter table public.foods drop constraint foods_check;
alter table public.foods add constraint foods_check check (
  (kind = 'custom' and source_id is null and workspace_id is not null and owner_role is not null)
  or (kind in ('usda', 'off') and source_id is not null and workspace_id is null and owner_id is null and owner_role is null)
  or (kind = 'ref'
    and source_id ~ '^((sov-in|sov-br|sov-tr|taco|ifct|tbca|turkomp):[a-z0-9][a-z0-9-]{0,31}|usda:[1-9][0-9]{0,9})$'
    and workspace_id is null and owner_id is null and owner_role is null)
  -- source_id is the barcode padded to 14 digits (private.community_barcode_key).
  or (kind = 'community' and source_id is not null and source_id ~ '^[0-9]{14}$'
    and workspace_id is null and owner_id is null and owner_role is null and brand is null));
create unique index foods_community_barcode_idx on public.foods (source_id) where kind = 'community';

-- ---- Private tables: no grants, RLS on without policies; only the functions below touch them ----------------------

-- How a shared food stands. foods.deleted_at is what hides it; this says why.
create table private.community_food_state (
  food_id uuid primary key references public.foods on delete cascade,
  hidden_at timestamptz,
  removed_at timestamptz
);

-- Counted from the rows each time, never stored: a deleted account takes its reports with it. dismissed_at: the team looked and
-- approved the food as it is, so the report no longer counts or shows; the row stays so that person cannot report it again.
create table private.community_food_reports (
  food_id uuid not null references public.foods on delete cascade,
  reporter_id uuid not null references auth.users on delete cascade,
  reason text not null check (reason in ('numbers', 'different_food', 'rude_spam', 'other')),
  created_at timestamptz not null default now(),
  dismissed_at timestamptz,
  primary key (food_id, reporter_id)
);
create index community_food_reports_reporter_idx on private.community_food_reports (reporter_id);

-- Foods waiting for a check: a frozen copy, so what is approved is what was looked at.
create table private.community_food_submissions (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references auth.users on delete cascade,
  source_food_id uuid not null unique references public.foods on delete cascade,
  barcode text not null check (barcode ~ '^[0-9]{14}$'),
  vals jsonb not null,
  reasons text[] not null check (cardinality(reasons) > 0),
  created_at timestamptz not null default now()
);
create index community_food_submissions_contributor_idx on private.community_food_submissions (contributor_id);
create index community_food_submissions_created_idx on private.community_food_submissions (created_at);

alter table private.community_food_state enable row level security;
alter table private.community_food_reports enable row level security;
alter table private.community_food_submissions enable row level security;
revoke all on private.community_food_state, private.community_food_reports, private.community_food_submissions
  from public, anon, authenticated, service_role;

-- ---- The checks (same as community-food.ts) -----------------------------------------------------------------------

create function private.community_barcode_check_ok(p_code14 text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_code14 ~ '^[0-9]{14}$' and p_code14 ~ '[1-9]'
    and (select sum(substr(p_code14, i, 1)::integer * case when i % 2 = 1 then 3 else 1 end) % 10 = 0
         from generate_series(1, 14) i);
$$;

-- The one key a barcode is shared under. Null: not 8 to 14 digits. A short UPC-E code becomes the UPC-A it stands for.
create function private.community_barcode_key(p_code text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text;
  v_last text;
  v_long text;
begin
  if p_code is null or p_code !~ '^[0-9]{8,14}$' then
    return null;
  end if;
  if char_length(p_code) = 8 and left(p_code, 1) = '0' then
    d := substr(p_code, 2, 6);
    v_last := right(d, 1);
    v_long := lpad('0' || case
        when v_last in ('0', '1', '2') then left(d, 2) || v_last || '0000' || substr(d, 3, 3)
        when v_last = '3' then left(d, 3) || '00000' || substr(d, 4, 2)
        when v_last = '4' then left(d, 4) || '00000' || substr(d, 5, 1)
        else left(d, 5) || '0000' || v_last
      end || right(p_code, 1), 14, '0');
    if private.community_barcode_check_ok(v_long) then
      return v_long;
    end if;
  end if;
  return lpad(p_code, 14, '0');
end;
$$;

-- A link, an address, a phone number or an invitation to get in touch.
create function private.community_name_has_contact(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select n ~ '[\u0001-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]'
    or n ~ '@'
    or n ~ '://|https?:|www\.'
    or n ~ '[a-z0-9]\.(com|net|org|info|biz|co|in|app|io|me|uk|us|link|shop|store|online|site|xyz|ly|gl|gg|ru|cn|br|tr|de|fr|es)([^a-z]|$)'
    or n ~ '([0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F][\s().+-]*){7}'
    or n ~ '(^|[^a-z])(whats ?app|telegram|instagram|insta|snapchat|facebook|tiktok|gmail|e-?mail|phone|call me|call us|text me|dm me|dm us)([^a-z]|$)'
  from (select lower(regexp_replace(normalize(p_name, nfkc), '[\u00AD\u200B-\u200D\u2060\uFEFF]', '', 'g')) as n) x;
$$;

create function private.community_name_length_ok(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select char_length(btrim(p_name)) between 2 and 80
    and char_length(regexp_replace(btrim(p_name), '[^[:alpha:]]', '', 'g')) >= 2;
$$;

-- Over 20% (of the larger one) apart, and more than label rounding.
create function private.community_numbers_apart(a numeric, b numeric, p_least numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select abs(a - b) > p_least and abs(a - b) > 0.2 * greatest(a, b);
$$;

-- Everything that stops this food (food_values shape) from being shared at once. p_shared: the food already shared.
create function private.community_food_reasons(p_vals jsonb, p_barcode text, p_shared jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kcal numeric := (p_vals ->> 'kcal')::numeric;
  v_p numeric := (p_vals ->> 'protein')::numeric;
  v_c numeric := (p_vals ->> 'carbs')::numeric;
  v_f numeric := (p_vals ->> 'fat')::numeric;
  v_made numeric := 4 * v_p + 4 * v_c + 9 * v_f;
  v_out text[] := '{}';
begin
  if v_kcal not between 0 and 900 then
    v_out := v_out || 'calories_high'::text;
  end if;
  if v_p + v_c + v_f > 100 then
    v_out := v_out || 'macros_over'::text;
  end if;
  if abs(v_kcal - v_made) > greatest(25, 0.2 * v_made) then
    v_out := v_out || 'calories_mismatch'::text;
  end if;
  if not coalesce(private.community_barcode_check_ok(private.community_barcode_key(p_barcode)), false) then
    v_out := v_out || 'barcode'::text;
  end if;
  if not private.community_name_length_ok(p_vals ->> 'name') then
    v_out := v_out || 'name_length'::text;
  end if;
  if private.community_name_has_contact(p_vals ->> 'name') then
    v_out := v_out || 'name_contact'::text;
  end if;
  if p_shared is not null and (
      private.community_numbers_apart(v_kcal, (p_shared ->> 'kcal')::numeric, 5)
      or private.community_numbers_apart(v_p, (p_shared ->> 'protein')::numeric, 1)
      or private.community_numbers_apart(v_c, (p_shared ->> 'carbs')::numeric, 1)
      or private.community_numbers_apart(v_f, (p_shared ->> 'fat')::numeric, 1)) then
    v_out := v_out || 'clash'::text;
  end if;
  return v_out;
end;
$$;

-- ---- Writing a shared food -----------------------------------------------------------------------------------------

-- What leaves the writer's own food: no brand, no servings, and of the micronutrients only those on a pack.
create function private.community_food_public_values(p_vals jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_vals || jsonb_build_object('brand', null, 'servings', '[]'::jsonb, 'micros', coalesce((
    select jsonb_object_agg(m.key, m.value) from jsonb_each(p_vals -> 'micros') m
    where m.key in ('addedSugar', 'potassium', 'calcium', 'iron', 'vitaminC', 'vitaminD', 'cholesterol')), '{}'::jsonb));
$$;

-- Makes the barcode's shared food, or gives it a new version, and shows it. The caller holds the barcode's lock.
create function private.community_food_publish(p_barcode14 text, p_vals jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vals jsonb := private.community_food_public_values(p_vals);
  v_day timestamptz := date_trunc('day', now(), 'UTC');
  v_food uuid;
  v_version uuid;
begin
  select f.id into v_food from public.foods f where f.kind = 'community' and f.source_id = p_barcode14 for update;
  if not found then
    insert into public.foods (kind, source_id, name, created_at)
    values ('community', p_barcode14, v_vals ->> 'name', v_day) returning id into v_food;
  end if;
  insert into public.food_versions (food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg,
    micros, servings, created_at)
  values (v_food, v_vals ->> 'name', (v_vals ->> 'kcal')::numeric, (v_vals ->> 'protein')::numeric,
    (v_vals ->> 'carbs')::numeric, (v_vals ->> 'fat')::numeric, (v_vals ->> 'fiber')::numeric, (v_vals ->> 'sugar')::numeric,
    (v_vals ->> 'sat_fat')::numeric, (v_vals ->> 'sodium')::numeric, v_vals -> 'micros', '[]'::jsonb, v_day)
  returning id into v_version;
  update public.foods set current_version_id = v_version, name = v_vals ->> 'name', deleted_at = null where id = v_food;
  insert into private.community_food_state (food_id) values (v_food)
  on conflict (food_id) do update set hidden_at = null, removed_at = null;
  return v_food;
end;
$$;

-- A waiting copy leaves the queue when its food is deleted, or changed any other way than by sharing it again: what waits
-- is what the writer last chose to share. Runs for save_custom_food too, so older apps need no change; save_shared_food puts
-- its new copy in afterwards.
create function private.community_food_source_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.community_food_submissions s where s.source_food_id = new.id;
  return null;
end;
$$;
create trigger community_food_source_changed after update of deleted_at, current_version_id, barcode on public.foods
  for each row when (new.kind = 'custom' and (new.current_version_id is distinct from old.current_version_id
    or new.barcode is distinct from old.barcode or (new.deleted_at is not null and old.deleted_at is null)))
  execute function private.community_food_source_changed();

-- ---- For the app -----------------------------------------------------------------------------------------------------

-- Saves the caller's own food (save_custom_food: same input and rules) and, when p_share, shares it or puts it in the queue.
-- p_share false on a food that waits takes it back. Answers {version_id, status: private|shared|held, reasons}.
create function public.save_shared_food(p_food jsonb, p_share boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_version uuid;
  v_food public.foods;
  v_code text;
  v_shared public.foods;
  v_vals jsonb;
  v_reasons text[];
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_share is null or p_food is null or jsonb_typeof(p_food) <> 'object' or p_food ? 'delete' then
    raise exception 'The food is not valid.' using errcode = '22023';
  end if;
  -- Checks membership, ownership, values and its own rate limit.
  v_version := public.save_custom_food(p_food);
  select f.* into v_food from public.foods f join public.food_versions v on v.food_id = f.id where v.id = v_version;
  -- A coach may edit another coach's pantry food, but only its writer decides to share it.
  if v_food.owner_id is distinct from v_uid then
    raise exception 'You can only share a food you added.' using errcode = '42501';
  end if;
  if not p_share then
    delete from private.community_food_submissions s where s.source_food_id = v_food.id;
    return jsonb_build_object('version_id', v_version, 'status', 'private', 'reasons', '[]'::jsonb);
  end if;
  v_code := private.community_barcode_key(v_food.barcode);
  if v_code is null then
    raise exception 'Only a food with a barcode can be shared.' using errcode = '22023';
  end if;
  if not private.rate_take('share_food:' || v_uid::text, interval '1 day', 20) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'You shared a lot of foods today. Turn sharing off to save this one.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('community_food:' || v_code, 0));
  select * into v_shared from public.foods f where f.kind = 'community' and f.source_id = v_code;
  v_vals := private.community_food_public_values(private.food_version_values(v_version));
  v_reasons := private.community_food_reasons(v_vals, v_food.barcode,
    case when v_shared.id is not null and v_shared.deleted_at is null
      then private.food_version_values(v_shared.current_version_id) end);
  if v_shared.deleted_at is not null then
    v_reasons := v_reasons || 'reported_before'::text;
  end if;

  delete from private.community_food_submissions s where s.source_food_id = v_food.id;
  if cardinality(v_reasons) > 0 then
    insert into private.community_food_submissions (contributor_id, source_food_id, barcode, vals, reasons)
    values (v_uid, v_food.id, v_code, v_vals, v_reasons);
    return jsonb_build_object('version_id', v_version, 'status', 'held', 'reasons', to_jsonb(v_reasons));
  end if;
  -- The same food is already shared: nothing to add.
  if v_shared.id is null then
    perform private.community_food_publish(v_code, v_vals);
  end if;
  return jsonb_build_object('version_id', v_version, 'status', 'shared', 'reasons', '[]'::jsonb);
end;
$$;

-- One report per person per food; the third hides it. A report of an older version is dropped: its numbers are already
-- replaced. Always answers the same, so nobody learns what others did.
create function public.report_community_food(p_version_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_food uuid;
begin
  if v_uid is null or not exists (select 1 from public.workspace_members m where m.user_id = v_uid) then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_version_id is null or p_reason is null or p_reason not in ('numbers', 'different_food', 'rude_spam', 'other') then
    raise exception 'Choose what is wrong.' using errcode = '22023';
  end if;
  if not private.rate_take('report_food:' || v_uid::text, interval '1 day', 20) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'You sent a lot of reports today. Try again tomorrow.';
  end if;
  select f.id into v_food from public.foods f
  where f.id = (select v.food_id from public.food_versions v where v.id = p_version_id)
    and f.current_version_id = p_version_id and f.kind = 'community' and f.deleted_at is null
  for update;
  if not found then
    return;
  end if;
  insert into private.community_food_reports (food_id, reporter_id, reason) values (v_food, v_uid, p_reason)
  on conflict do nothing;
  if not found then
    return;
  end if;
  -- The food's row lock above makes reports of one food count one after another.
  if (select count(*) from private.community_food_reports r where r.food_id = v_food and r.dismissed_at is null) >= 3 then
    update private.community_food_state s set hidden_at = now() where s.food_id = v_food;
    update public.foods f set deleted_at = now() where f.id = v_food;
  end if;
end;
$$;

-- A hidden food stays readable to someone who already logged it or cooks with it: without its numbers their own meal,
-- recipe or plan would lose a line. For the foods policy; answers only about the caller.
create function public.uses_community_food(p_food_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.food_versions v join public.meal_items i on i.food_version_id = v.id
      where v.food_id = p_food_id and i.client_id = (select auth.uid()))
    or exists (select 1 from public.food_versions v join public.recipe_ingredients i on i.food_version_id = v.id
      join public.recipes r on r.id = i.recipe_id
      where v.food_id = p_food_id and (r.owner_id = (select auth.uid())
        or (r.owner_role = 'coach' and r.workspace_id = any ((select public.my_coach_workspaces())::uuid[]))))
    or exists (select 1 from public.food_versions v join public.meal_plan_items i on i.food_version_id = v.id
      where v.food_id = p_food_id and i.workspace_id = any ((select public.my_coach_workspaces())::uuid[]));
$$;

alter policy foods_select on public.foods using (
  kind in ('usda', 'off', 'ref')
  or (kind = 'community' and case when deleted_at is null then true else public.uses_community_food(id) end)
  or workspace_id = any ((select public.my_coach_workspaces())::uuid[])
  or (workspace_id = any ((select public.my_client_workspaces())::uuid[])
    and (owner_role = 'coach' or owner_id = (select auth.uid()))));

-- ---- The queue (the owner, or a helper the owner made support) --------------------------------------------------------

create function public.admin_community_food_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.admin_require('support');
  return (
    with waiting as (
      select 'held' as kind, s.id, s.barcode, s.vals, to_jsonb(s.reasons) as reasons, null::jsonb as reports, s.created_at as since,
        (select private.food_version_values(f.current_version_id) from public.foods f
          where f.kind = 'community' and f.source_id = s.barcode and f.deleted_at is null) as shared
      from private.community_food_submissions s
      union all
      select 'hidden', f.id, f.source_id, private.food_version_values(f.current_version_id), '[]'::jsonb,
        (select jsonb_object_agg(r.reason, r.n) from (select x.reason, count(*) as n
          from private.community_food_reports x
          where x.food_id = f.id and x.dismissed_at is null group by x.reason) r),
        t.hidden_at, null::jsonb
      from private.community_food_state t join public.foods f on f.id = t.food_id
      where t.hidden_at is not null and t.removed_at is null)
    select jsonb_build_object('total', (select count(*) from waiting), 'items', coalesce((
      select jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'barcode', w.barcode, 'name', w.vals ->> 'name',
        'kcal', w.vals -> 'kcal', 'protein', w.vals -> 'protein', 'carbs', w.vals -> 'carbs', 'fat', w.vals -> 'fat',
        'reasons', w.reasons, 'reports', coalesce(w.reports, '{}'::jsonb), 'since', w.since,
        'shared', case when w.shared is not null then jsonb_build_object('name', w.shared ->> 'name', 'kcal', w.shared -> 'kcal',
          'protein', w.shared -> 'protein', 'carbs', w.shared -> 'carbs', 'fat', w.shared -> 'fat') end) order by w.since, w.id)
      from (select * from waiting order by since, id limit 100) w), '[]'::jsonb)));
end;
$$;

-- approve: share it as it is. fix: share it with p_food's name, kcal, protein, carbs and fat. delete: nobody else sees it.
create function public.admin_decide_community_food(p_kind text, p_id uuid, p_action text, p_food jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_vals jsonb;
  v_reasons text[];
  v_food uuid;
begin
  perform private.admin_require('support');
  if p_id is null or coalesce(p_kind, '') not in ('held', 'hidden') or coalesce(p_action, '') not in ('approve', 'fix', 'delete')
     or (p_action = 'fix') <> (p_food is not null) then
    raise exception 'admin: that request is not valid' using errcode = '22023';
  end if;

  -- The barcode's lock first, the same order as save_shared_food.
  if p_kind = 'held' then
    select s.barcode into v_code from private.community_food_submissions s where s.id = p_id;
  else
    select f.source_id into v_code from public.foods f where f.id = p_id and f.kind = 'community';
  end if;
  if v_code is not null then
    perform pg_advisory_xact_lock(hashtextextended('community_food:' || v_code, 0));
    if p_kind = 'held' then
      select s.vals into v_vals from private.community_food_submissions s where s.id = p_id for update;
    else
      select private.food_version_values(f.current_version_id) into v_vals
      from public.foods f join private.community_food_state t on t.food_id = f.id
      where f.id = p_id and t.hidden_at is not null and t.removed_at is null for update of f, t;
    end if;
  end if;
  if v_vals is null then
    raise exception 'admin: that food is no longer waiting' using errcode = 'P0002';
  end if;

  if p_action = 'delete' then
    if p_kind = 'held' then
      delete from private.community_food_submissions s where s.id = p_id;
    else
      -- The row stays for meals that already use it, and so a new share of this barcode is looked at first.
      update private.community_food_state t set removed_at = now() where t.food_id = p_id;
    end if;
  else
    if p_action = 'fix' then
      v_vals := v_vals || (select jsonb_object_agg(e.key, e.value) from jsonb_each(private.food_values(p_food)) e
        where e.key in ('name', 'kcal', 'protein', 'carbs', 'fat'));
      -- A part cannot be more than its whole.
      if (v_vals ->> 'sugar')::numeric > (v_vals ->> 'carbs')::numeric then
        v_vals := v_vals || '{"sugar": null}'::jsonb;
      end if;
      if (v_vals ->> 'sat_fat')::numeric > (v_vals ->> 'fat')::numeric then
        v_vals := v_vals || '{"sat_fat": null}'::jsonb;
      end if;
    end if;
    -- A person may overrule a sum that does not add up, a clash or a name that only looked like contact details. Not these.
    v_reasons := private.community_food_reasons(v_vals, v_code, null);
    if v_reasons && array['calories_high', 'macros_over', 'name_length', 'barcode']
       or (p_action = 'fix' and 'name_contact' = any (v_reasons)) then
      raise exception 'admin: %', case
        when 'barcode' = any (v_reasons) then 'this barcode is not a real one, so the food can only be deleted'
        when 'calories_high' = any (v_reasons) then 'calories cannot be over 900 per 100 g'
        when 'macros_over' = any (v_reasons) then 'protein, carbs and fat cannot add up to more than 100 g'
        when 'name_length' = any (v_reasons) then 'the name needs 2 to 80 letters'
        else 'the name cannot have a link or contact details' end using errcode = '22023';
    end if;
    if p_kind = 'hidden' and p_action = 'approve' then
      update public.foods f set deleted_at = null where f.id = p_id;
      update private.community_food_state t set hidden_at = null where t.food_id = p_id;
      update private.community_food_reports r set dismissed_at = now() where r.food_id = p_id and r.dismissed_at is null;
    else
      v_food := private.community_food_publish(v_code, v_vals);
      -- New numbers: people may report again.
      delete from private.community_food_reports r where r.food_id = v_food;
      if p_kind = 'held' then
        delete from private.community_food_submissions s where s.id = p_id;
      end if;
    end if;
  end if;
  perform private.admin_audit(p_action || '_shared_food', null,
    jsonb_build_object('queue', p_kind, 'barcode', v_code, 'name', v_vals ->> 'name'));
end;
$$;

-- ---- Meals, recipes and plans accept a shared food --------------------------------------------------------------------

-- Patched in place, not restated: a restated copy would undo another migration's change to the same function.
do $$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
      ('public.add_meal_items(uuid,jsonb)', '(f.kind in (''usda'', ''off'', ''ref'')',
        '(f.kind in (''usda'', ''off'', ''ref'', ''community'')'),
      ('public.save_recipe(jsonb,jsonb)', '(f.kind in (''usda'', ''off'', ''ref'')',
        '(f.kind in (''usda'', ''off'', ''ref'', ''community'')'),
      ('private.meal_plan_build_item(uuid,jsonb,boolean)', '(f.kind in (''usda'', ''off'', ''ref'')',
        '(f.kind in (''usda'', ''off'', ''ref'', ''community'')'),
      -- The first three refuse a deleted food themselves; this one does not, and a hidden food's name may be why it is hidden.
      ('public.recipe_food_names(uuid,uuid[])', '(f.kind in (''ref'', ''usda'', ''off'')',
        '(f.kind in (''ref'', ''usda'', ''off'') or (f.kind = ''community'' and f.deleted_at is null)')) as t (fn, was, now) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.was, ''))) / length(r.was) <> 1 then
      raise exception 'community_barcodes: the food kinds in % are not where expected', r.fn;
    end if;
    execute replace(v_def, r.was, r.now);
  end loop;
end;
$$;

-- ---- Who may call what ------------------------------------------------------------------------------------------------

revoke execute on function
  private.community_barcode_check_ok(text), private.community_barcode_key(text), private.community_name_has_contact(text),
  private.community_name_length_ok(text), private.community_numbers_apart(numeric, numeric, numeric),
  private.community_food_reasons(jsonb, text, jsonb), private.community_food_public_values(jsonb),
  private.community_food_publish(text, jsonb), private.community_food_source_changed(),
  public.save_shared_food(jsonb, boolean), public.report_community_food(uuid, text), public.uses_community_food(uuid),
  public.admin_community_food_queue(), public.admin_decide_community_food(text, uuid, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_shared_food(jsonb, boolean), public.report_community_food(uuid, text),
  public.uses_community_food(uuid), public.admin_community_food_queue(),
  public.admin_decide_community_food(text, uuid, text, jsonb) to authenticated;
