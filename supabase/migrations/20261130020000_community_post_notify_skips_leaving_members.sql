-- A coach's post could fail ("violates foreign key constraint community_notifications_recipient_id_fkey") when a
-- member's account was being deleted at the same moment: the trigger read the member before the delete committed,
-- then the notification's key check found the user gone. Locking each recipient's user row (FOR KEY SHARE) makes the
-- trigger wait for a delete in progress and then skip that member (Postgres re-checks locked rows that changed
-- meanwhile). This is the trigger that fans out to every member, so it is the one seen failing.
-- TODO: the comment and reaction triggers (notify the post's author) and the report trigger (notifies the coaches)
-- can hit the same error if a recipient is deleted at that moment; the same FOR KEY SHARE guard would cover them.
-- Not changed here.
create or replace function public.community_notify_post() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.workspace_members m
    where m.workspace_id = new.workspace_id and m.user_id = new.author_id and m.role in ('owner', 'staff')
  ) then
    insert into public.community_notifications (workspace_id, community_id, recipient_id, kind, post_id, actor_id)
    select new.workspace_id, new.community_id, u.id, 'coach_post', new.id, new.author_id
    from public.community_members cm
    join auth.users u on u.id = cm.user_id
    where cm.community_id = new.community_id and cm.removed_at is null and cm.user_id <> new.author_id
    for key share of u;
  end if;
  return new;
end;
$$;
