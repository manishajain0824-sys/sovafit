import type { Metadata } from 'next';
import { OVERRIDE_PICTURE_COLUMNS, ownExerciseImages } from '@caltracker/shared';
import { exercisePageTitle } from '@/lib/page-titles';
import { getExercise } from '@/lib/page-data';
import { notFound } from 'next/navigation';
import { parseYoutubeUrl, libraryKind, toLibraryTrackingType, youtubeFormSearchUrl } from '@caltracker/shared';
import { ButtonLink, Card, Chip } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { ExerciseForm } from '../exercise-form';
import { TRACKING_LABELS } from '../filters';
import styles from '../exercises.module.css';
import { BackToExercises } from './back-link';
import { DetailStar } from './detail-star';
import { OverrideForm } from './override-form';
import { ExercisePhotos } from './exercise-photos';
import { OverridePictures } from './override-pictures';
import { signOverridePictures } from '@/lib/exercise-override-photos';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return exercisePageTitle((await params).id);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ExercisePage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId, workspaceName, userId } = await requireCoach();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createServerSupabase();
  const [exercise, override, favourite] = await Promise.all([
    getExercise(id),
    supabase
      .from('exercise_overrides')
      .select(`exercise_id, youtube_url, coach_notes, ${OVERRIDE_PICTURE_COLUMNS}` as const)
      .eq('exercise_id', id)
      .eq('workspace_id', workspaceId)
      .maybeSingle(),
    supabase.from('exercise_favorites').select('exercise_id').eq('exercise_id', id).eq('coach_id', userId).maybeSingle(),
  ]);
  if (override.error) throw new Error(`Could not load exercise notes: ${override.error.message}`);
  const ex = exercise;
  if (!ex) notFound();

  const isCustom = ex.source === 'custom';
  const pinned = override.data?.youtube_url ?? ex.youtube_url;
  const videoId = pinned ? parseYoutubeUrl(pinned)?.videoId : undefined;
  const imageUrl = (path: string) => supabase.storage.from('exercise-images').getPublicUrl(path).data.publicUrl;
  // The coach's own pictures of a built-in (board EX1), signed: the bucket is private to the workspace.
  const ownPictures = !isCustom && override.data ? ((await signOverridePictures(supabase, [override.data])).get(ex.id) ?? []) : [];

  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  // A cardio machine or a sled reads as what newer builds track (tracking_type_v2), not the older kind.
  const trackingLabel = TRACKING_LABELS[libraryKind(ex.tracking_type, ex.tracking_type_v2)];
  const secondary = ex.secondary_muscles.filter((m) => !ex.primary_muscles.includes(m));

  // Approved phone mockup (row 5): a full-screen page with ‹ Exercises and the star in a top bar that sticks, then the
  // name and "tracking · equipment". The coach's own video and notes come next (high on the page), then the photos,
  // the muscles and the steps; a custom exercise's edit form is last. Wider screens show the same, unstuck, in a
  // readable column (about 70 characters a line).
  return (
    <div className={`${styles.page} ${styles.detailPage}`}>
      <div className={styles.detailBar}>
        <BackToExercises />
        <DetailStar id={ex.id} name={ex.name} initial={favourite.data !== null} />
      </div>

      <header className={styles.detailHead}>
        <h1 className={styles.title}>{ex.name}</h1>
        <p className={styles.detailCaption}>
          {trackingLabel}
          {ex.equipment ? ` · ${capital(ex.equipment)}` : ''}
          {isCustom ? ' · Custom' : ''}
        </p>
      </header>

      {/* The coach's own content (video, notes) comes first, above the long library text (B review). */}
      <Card>
        <section>
          <h2 className={styles.sectionHeading}>Video</h2>
          {videoId ? (
            <iframe
              className={styles.video}
              src={`https://www.youtube-nocookie.com/embed/${videoId}`}
              title={`${ex.name} form video`}
              allow="encrypted-media; picture-in-picture"
              allowFullScreen
              loading="lazy"
            />
          ) : (
            <ButtonLink
              variant="secondary"
              href={youtubeFormSearchUrl(ex.name)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Watch form on YouTube
            </ButtonLink>
          )}
        </section>
      </Card>

      {!isCustom && override.data?.coach_notes ? (
        <Card>
          <section>
            <h2 className={styles.sectionHeading}>Your notes</h2>
            <p className={styles.notes}>{override.data.coach_notes}</p>
          </section>
        </Card>
      ) : null}

      {isCustom ? null : (
        <Card>
          <section>
            <h2 className={styles.sectionHeading}>Your video and notes</h2>
            <OverrideForm
              exerciseId={ex.id}
              youtubeUrl={override.data?.youtube_url ?? null}
              coachNotes={override.data?.coach_notes ?? null}
            />
          </section>
        </Card>
      )}

      {isCustom ? (
        <Card>
          <section aria-labelledby="photos-heading">
            <h2 id="photos-heading" className={styles.sectionHeading}>
              Photos
            </h2>
            <ExercisePhotos workspaceId={workspaceId} exerciseId={ex.id} name={ex.name} paths={ex.image_paths} />
          </section>
        </Card>
      ) : (
        <Card>
          <OverridePictures
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            exerciseId={ex.id}
            name={ex.name}
            defaultUrls={ownExerciseImages(ex.image_paths).slice(0, 2).map(imageUrl)}
            pictures={ownPictures}
          />
        </Card>
      )}

      <section className={styles.detailSection} aria-labelledby="muscles-heading">
        <h2 id="muscles-heading" className={styles.detailHeading}>
          Muscles
        </h2>
        {ex.primary_muscles.length + secondary.length > 0 ? (
          <div className={styles.muscleChips}>
            {ex.primary_muscles.map((m) => (
              <Chip key={m} tone="neutral">
                {capital(m)}
              </Chip>
            ))}
            {secondary.map((m) => (
              <Chip key={m} tone="neutral">
                {capital(m)}
              </Chip>
            ))}
          </div>
        ) : (
          <p className={styles.notes}>None listed</p>
        )}
      </section>

      {ex.instructions.length > 0 ? (
        <section className={styles.detailSection} aria-labelledby="steps-heading">
          <h2 id="steps-heading" className={styles.detailHeading}>
            How to do it
          </h2>
          <ol className={styles.steps}>
            {ex.instructions.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}

      {isCustom ? (
        <Card>
          <section>
            <h2 className={styles.sectionHeading}>Edit exercise</h2>
            <ExerciseForm
              exerciseId={ex.id}
              initial={{
                name: ex.name,
                trackingType: toLibraryTrackingType(ex.tracking_type),
                primaryMuscles: ex.primary_muscles,
                equipment: ex.equipment,
                instructions: ex.instructions,
                youtubeUrl: ex.youtube_url,
              }}
            />
          </section>
        </Card>
      ) : null}
    </div>
  );
}
