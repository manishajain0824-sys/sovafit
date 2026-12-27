-- The coach's Messages list and the unread badge in one read (web: apps/web/src/app/(coach)/messages/data.ts).
-- Until now the website read clients, conversations, read marks and the newest 1,000 messages, then two more requests for
-- every conversation older than those: a workspace with many quiet clients could pass the host's limit per page.
--
-- One row per CURRENT client of the workspace: their name, conversation, latest message and the number of messages from
-- someone else after the caller's own read mark. Nothing for anyone who isn't a coach of that workspace with the second step
-- done (my_coach_workspaces). It runs as the caller, so every table's own access rules still apply to each row.
-- Newest conversation first, so the API's row limit cuts off the quietest ones.
create function public.coach_inbox(p_workspace uuid)
returns table (
  client_id uuid, client_name text, conversation_id uuid, last_message_at timestamptz,
  last_body text, last_image_paths text[], last_sender_id uuid, unread integer)
language sql stable security invoker set search_path = '' as $$
  select w.user_id, p.full_name, c.id, c.last_message_at, l.body, l.image_paths, l.sender_id, coalesce(u.n, 0)::int
  from public.workspace_members w
  left join public.profiles p on p.id = w.user_id
  left join public.conversations c on c.workspace_id = w.workspace_id and c.client_id = w.user_id
  left join public.conversation_reads r on r.conversation_id = c.id and r.user_id = (select auth.uid())
  left join lateral (
    select m.body, m.image_paths, m.sender_id from public.messages m
    where m.conversation_id = c.id
    order by m.created_at desc, m.id desc
    limit 1) l on true
  left join lateral (
    select count(*) as n from public.messages m
    where m.conversation_id = c.id and m.sender_id <> (select auth.uid())
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)) u on true
  where w.workspace_id = p_workspace and w.role = 'client'
    and p_workspace = any ((select public.my_coach_workspaces())::uuid[])
  order by c.last_message_at desc nulls last, w.user_id;
$$;
revoke execute on function public.coach_inbox(uuid) from public, anon, service_role;
grant execute on function public.coach_inbox(uuid) to authenticated;
