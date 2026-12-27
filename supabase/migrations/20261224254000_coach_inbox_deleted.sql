-- The coach's Messages list and badge once private messages can be deleted (20261224195000_private_delete.sql).
--
--   coach_inbox         as in 20261224253000_coach_inbox.sql, but a message its sender deleted is not unread, and
--                       last_deleted says that the latest one is deleted: its row holds words for older apps ("This
--                       message was deleted"), which the website replaces with its own line.
--   coach_inbox_unread  the badge on every page: only the total of those unread counts. Same rows, same access rules.
--
-- Both run as the caller, so every table's own access rules apply, and give nothing to anyone who isn't a coach of that
-- workspace with the second step done (my_coach_workspaces). Release order: this migration, then the website.

set local lock_timeout = '5s';

-- A new result column needs a new function; both statements are in one transaction, so there is no moment without it.
drop function public.coach_inbox(uuid);
create function public.coach_inbox(p_workspace uuid)
returns table (
  client_id uuid, client_name text, conversation_id uuid, last_message_at timestamptz,
  last_body text, last_image_paths text[], last_sender_id uuid, last_deleted boolean, unread integer)
language sql stable security invoker set search_path = '' as $$
  select w.user_id, p.full_name, c.id, c.last_message_at, l.body, l.image_paths, l.sender_id,
    l.deleted_at is not null, coalesce(u.n, 0)::int
  from public.workspace_members w
  left join public.profiles p on p.id = w.user_id
  left join public.conversations c on c.workspace_id = w.workspace_id and c.client_id = w.user_id
  left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = (select auth.uid())
  left join lateral (
    select m.body, m.image_paths, m.sender_id, m.deleted_at from public.messages m
    where m.conversation_id = c.id
    order by m.created_at desc, m.id desc
    limit 1) l on true
  left join lateral (
    select count(*) as n from public.messages m
    where m.conversation_id = c.id and m.sender_id <> (select auth.uid()) and m.deleted_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)) u on true
  where w.workspace_id = p_workspace and w.role = 'client'
    and p_workspace = any ((select public.my_coach_workspaces())::uuid[])
  order by c.last_message_at desc nulls last, w.user_id;
$$;
revoke execute on function public.coach_inbox(uuid) from public, anon, service_role;
grant execute on function public.coach_inbox(uuid) to authenticated;

create function public.coach_inbox_unread(p_workspace uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(u.n), 0)::int
  from public.workspace_members w
  join public.conversations c on c.workspace_id = w.workspace_id and c.client_id = w.user_id
  left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = (select auth.uid())
  cross join lateral (
    select count(*) as n from public.messages m
    where m.conversation_id = c.id and m.sender_id <> (select auth.uid()) and m.deleted_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)) u
  where w.workspace_id = p_workspace and w.role = 'client'
    and p_workspace = any ((select public.my_coach_workspaces())::uuid[]);
$$;
revoke execute on function public.coach_inbox_unread(uuid) from public, anon, service_role;
grant execute on function public.coach_inbox_unread(uuid) to authenticated;
