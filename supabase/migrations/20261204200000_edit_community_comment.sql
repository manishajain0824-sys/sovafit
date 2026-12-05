-- Edit your own community comment (not posts). Only the author, any time, no notification; edited_at marks it.
-- Reports keep the words they were filed with: report_community_content already copies the body into
-- community_reports.target_body when the report is made, and nothing ever updates that copy.

alter table public.community_comments add column edited_at timestamptz;

-- Same rules as posting a comment (community_comment_before_insert): the caller must still be able to see the post,
-- and the words are trimmed and checked by the table (1 to 1000 characters, not blank: 23514). Anything the caller
-- may not touch (someone else's comment, another workspace, a comment that doesn't exist) is the same 42501.
create function public.edit_community_comment(p_comment_id uuid, p_body text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
  c public.community_comments%rowtype;
  v_post_author uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_at timestamptz;
begin
  if v_me is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into c from public.community_comments x where x.id = p_comment_id for update;
  if not found or c.author_id <> v_me or not public.can_view_community(c.community_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select p.author_id into v_post_author from public.community_posts p where p.id = c.post_id;
  if not found or public.has_blocked(c.workspace_id, v_post_author) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Unchanged words are not an edit.
  if v_body = c.body then
    return c.edited_at;
  end if;
  update public.community_comments set body = v_body, edited_at = now() where id = c.id returning edited_at into v_at;
  return v_at;
end;
$$;

revoke execute on function public.edit_community_comment(uuid, text) from public, anon;
grant execute on function public.edit_community_comment(uuid, text) to authenticated;
