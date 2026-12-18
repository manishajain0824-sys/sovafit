-- Recipe photo cleanup (follow-up to #555 security review, should-fix 1).
-- The recipe-photos bucket already refuses files over 200 KB and anything but WebP/JPEG (20261218450000). What it
-- could not do is clean up: a photo is uploaded before save_recipe, so an upload that is never saved, or a replaced
-- photo, stayed forever. recipe_photo_files_to_prune lists files (and thumbnails) older than 1 day that no recipe
-- uses as its current photo; the nightly 'group-photo-prune' job (send-push) removes them. Service role only.
create function public.recipe_photo_files_to_prune(p_limit integer default 100) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  cross join lateral (select regexp_replace(o.name, '-thumb\.(webp|jpg)$', '.\1') as main) f
  where o.bucket_id = 'recipe-photos'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.recipes r where r.photo_path = f.main)
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 0), 1000);
$$;
revoke execute on function public.recipe_photo_files_to_prune(integer) from public, anon, authenticated;
grant execute on function public.recipe_photo_files_to_prune(integer) to service_role;
