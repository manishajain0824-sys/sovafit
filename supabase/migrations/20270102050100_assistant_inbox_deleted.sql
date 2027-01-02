-- Sova (the coach's assistant) lists who is waiting for a reply: the client wrote last. assistant_read_inbox took the
-- newest message even when it had been deleted, so a message the client took back still counted as one to answer, and a
-- reply the coach took back still counted as an answer.
--
-- assistant_read_inbox, as in 20261231230000_assistant_client_switch.sql, except: last_message_at and last_from_client
-- are those of the newest message that is not deleted (null and false when there is none). The coach's own Messages page
-- (coach_inbox) still shows "message deleted" and is not changed.
--
-- Same arguments, columns, access checks and grants; still runs as the caller, so every table's own rules apply. No
-- message text is returned. No data changes. Any release order works.
set lock_timeout = '5s';

create or replace function public.assistant_read_inbox(p_workspace uuid)
returns table (client_id uuid, last_message_at timestamptz, last_from_client boolean, unread integer)
language sql stable security invoker set search_path = '' as $$
  select i.client_id, l.created_at, coalesce(l.sender_id = i.client_id, false), i.unread
  from public.coach_inbox(p_workspace) i
  join public.assistant_read_clients(p_workspace) c on c.client_id = i.client_id
  left join lateral (
    select m.created_at, m.sender_id from public.messages m
    where m.conversation_id = i.conversation_id and m.deleted_at is null
    order by m.created_at desc, m.id desc
    limit 1) l on true;
$$;
