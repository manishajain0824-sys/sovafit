-- Community profile card (owner-approved mockup, 8 Dec 2026). Tapping a member's photo or initials in Community opens
-- a small card: photo and name always; member since, streak, workouts, stickers discovered, a one-line bio and a shelf
-- of up to 6 earned stickers only when the member switched each one on. New members show only name and photo.
--
-- 1. public.profile_cards: the member's own settings (bio, shelf, one switch per item). Owner-only RLS: nobody else
--    reads or writes the table itself. Cascades from the account.
-- 2. private.profile_card_guard(): the shelf holds only stickers the member actually earned, no repeats.
-- 3. public.get_profile_card(user, community): what another member (or the coach) sees. A definer that checks the
--    caller can view the community (can_view_community: paused clients and coaches without two-step are refused there),
--    the person is an active member of it, the caller has not blocked them, and the caller can already see them in the
--    community (roster privacy, 20261121005000: a client can't look up a client who never posted, commented or
--    reacted). It returns only the switched-on fields, computed from that workspace's records.
-- Never on the card, not even as an option: weight, body fat, Apple Health, pain flags, coach notes, Instagram.
-- Deploys before the app change (the app calls get_profile_card); harmless on its own.

set lock_timeout = '5s';

create schema if not exists private;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------------------------------------------

create table public.profile_cards (
  user_id uuid primary key references auth.users on delete cascade,
  -- One line, up to 80 characters, no links.
  bio text not null default '' check (
    char_length(bio) <= 80 and bio !~ '[\r\n]' and bio !~* '(https?://|www\.)'
  ),
  -- Sticker keys in the order shown; checked against sticker_awards by the guard below.
  shelf text[] not null default '{}' check (cardinality(shelf) <= 6 and array_position(shelf, null) is null),
  show_member_since boolean not null default false,
  show_streak boolean not null default false,
  show_workouts boolean not null default false,
  show_stickers boolean not null default false,
  show_bio boolean not null default false,
  show_shelf boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.profile_cards enable row level security;

revoke all on public.profile_cards from anon, authenticated;
grant select, insert, update, delete on public.profile_cards to authenticated;

create policy profile_cards_select_own on public.profile_cards for select to authenticated
  using (user_id = (select auth.uid()));
create policy profile_cards_insert_own on public.profile_cards for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy profile_cards_update_own on public.profile_cards for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy profile_cards_delete_own on public.profile_cards for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Shelf guard
-- ---------------------------------------------------------------------------------------------------------------

-- Definer: reads sticker_awards whatever the caller's two-step state. Lives in private, so no API role can call it.
create function private.profile_card_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  missing text;
begin
  if cardinality(new.shelf) <> (select count(distinct k) from unnest(new.shelf) k) then
    raise exception 'A sticker can be on the shelf once.' using errcode = '23514', hint = 'shelf_duplicate';
  end if;
  select k into missing
  from unnest(new.shelf) k
  where not exists (select 1 from public.sticker_awards s where s.client_id = new.user_id and s.sticker_key = k)
  limit 1;
  if missing is not null then
    raise exception 'Only stickers you have earned can go on your shelf.' using errcode = '23514', hint = 'shelf_not_earned';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function private.profile_card_guard() from public, anon, authenticated;

create trigger profile_cards_guard before insert or update on public.profile_cards
  for each row execute function private.profile_card_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Reading another member's card
-- ---------------------------------------------------------------------------------------------------------------

-- {user_id, first_name, last_name, avatar_path, is_coach} plus, only when switched on and not empty: member_since,
-- streak + streak_week (the app shows liveStreak), workouts, stickers_discovered, bio, shelf [{key, shiny}].
-- Null when the caller may not see this person's card.
create function public.get_profile_card(p_user_id uuid, p_community_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ws uuid;
  member public.community_members%rowtype;
  person public.profiles%rowtype;
  card public.profile_cards%rowtype;
  stats public.client_stats%rowtype;
  result jsonb;
  shelf jsonb;
  discovered int;
begin
  if me is null or p_user_id is null or not public.can_view_community(p_community_id) then
    return null;
  end if;
  select c.workspace_id into ws from public.communities c where c.id = p_community_id;

  select * into member from public.community_members cm
  where cm.community_id = p_community_id and cm.user_id = p_user_id and cm.removed_at is null;
  if not found then
    return null;
  end if;

  if p_user_id <> me then
    if public.has_blocked(ws, p_user_id) then
      return null;
    end if;
    -- Roster privacy: the coaches, the coach's view of their clients, or someone already seen in this community.
    if not (p_user_id = any ((select public.readable_people())::uuid[])
      or exists (select 1 from public.community_posts p where p.community_id = p_community_id and p.author_id = p_user_id)
      or exists (select 1 from public.community_comments c where c.community_id = p_community_id and c.author_id = p_user_id)
      or exists (select 1 from public.community_reactions r where r.community_id = p_community_id and r.user_id = p_user_id))
    then
      return null;
    end if;
  end if;

  select * into person from public.profiles p where p.id = p_user_id;
  if not found then
    return null;
  end if;
  result := jsonb_build_object('user_id', p_user_id, 'first_name', person.first_name, 'last_name', person.last_name,
    'avatar_path', person.avatar_path, 'is_coach', member.role = 'coach');

  select * into card from public.profile_cards pc where pc.user_id = p_user_id;
  if not found then
    return result;
  end if;

  if card.show_member_since then
    result := result || jsonb_build_object('member_since', member.joined_at);
  end if;
  if card.show_streak or card.show_workouts then
    select * into stats from public.client_stats s where s.client_id = p_user_id and s.workspace_id = ws;
    if card.show_streak then
      result := result || jsonb_build_object('streak', coalesce(stats.streak, 0), 'streak_week', stats.streak_week);
    end if;
    if card.show_workouts then
      result := result || jsonb_build_object('workouts', coalesce(stats.workouts, 0));
    end if;
  end if;
  if card.show_stickers then
    select count(*)::int into discovered from public.sticker_awards s where s.client_id = p_user_id and s.workspace_id = ws;
    result := result || jsonb_build_object('stickers_discovered', discovered);
  end if;
  if card.show_bio and btrim(card.bio) <> '' then
    result := result || jsonb_build_object('bio', btrim(card.bio));
  end if;
  if card.show_shelf and cardinality(card.shelf) > 0 then
    -- In the member's order, and only stickers held in this workspace (award rows are per workspace).
    select coalesce(jsonb_agg(jsonb_build_object('key', k.key, 'shiny', s.shiny) order by k.ord), '[]'::jsonb) into shelf
    from unnest(card.shelf) with ordinality as k(key, ord)
    join public.sticker_awards s on s.client_id = p_user_id and s.workspace_id = ws and s.sticker_key = k.key;
    if jsonb_array_length(shelf) > 0 then
      result := result || jsonb_build_object('shelf', shelf);
    end if;
  end if;
  return result;
end;
$$;

revoke execute on function public.get_profile_card(uuid, uuid) from public, anon;
grant execute on function public.get_profile_card(uuid, uuid) to authenticated;
