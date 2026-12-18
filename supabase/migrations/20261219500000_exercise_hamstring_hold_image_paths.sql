-- Pictures for "Isometric Hamstring Hold on Med Ball" (built in 20261218650000 with none; that migration's comment
-- says production gets the row "from the import": it does not, the import never runs on production). Sets image_paths
-- only where it is still empty and all four files (2 pictures + 2 thumbnails) are in the exercise-images bucket
-- (production after the staging copy, plan ~/sovafit-ops/plans/exercise-pictures-copy-2026-12-19.md). No-op on
-- staging (import already set them), local/CI (no files) and on re-runs. Add-only data change, no schema or policy.
update public.exercises e
set image_paths = array['caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp']
where e.external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'
  and e.source = 'builtin' and e.workspace_id is null
  and coalesce(cardinality(e.image_paths), 0) = 0
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/0-thumb.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1-thumb.webp')) = 4;
