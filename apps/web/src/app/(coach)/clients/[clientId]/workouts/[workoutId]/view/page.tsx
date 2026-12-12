import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ButtonLink, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { getClient, getWorkoutDoc } from '@/lib/page-data';
import { clientWorkoutPageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import calendarStyles from '@/components/calendar/calendar.module.css';
import { ViewWorkout } from './view-workout';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string; workoutId: string }> }): Promise<Metadata> {
  const { clientId, workoutId } = await params;
  return clientWorkoutPageTitle(clientId, workoutId);
}

/**
 * Read-only look at one client's workout (the Overview's "View workout"). Edit, top right, opens the same workout in
 * the builder; the back link returns to the Overview. A finished workout opens its log, as the builder page does.
 */
export default async function ViewClientWorkoutPage({ params }: { params: Promise<{ clientId: string; workoutId: string }> }) {
  const { workspaceId, unitPrefs: units } = await requireCoach();
  const { clientId, workoutId } = await params;
  const [client, loaded] = await Promise.all([getClient(clientId), getWorkoutDoc(workoutId)]);
  if (!client || client.removedAt !== null || !loaded || loaded.clientId !== client.id || !loaded.scheduledOn) notFound();
  const supabase = await createServerSupabase();
  const done = await supabase
    .from('workout_logs')
    .select('id')
    .eq('workout_id', workoutId)
    .eq('workspace_id', workspaceId)
    .eq('status', 'completed')
    .limit(1)
    .maybeSingle();
  if (done.error) throw new Error(`Could not check the workout: ${done.error.message}`);
  if (done.data) redirect(`/clients/${client.id}/logs/${done.data.id}`);
  return (
    <div className={calendarStyles.page}>
      <PageHeader
        back={{ href: `/clients/${client.id}`, label: client.name }}
        title={loaded.doc.name}
        action={
          <ButtonLink href={`/clients/${client.id}/workouts/${workoutId}`} variant="secondary" prefetch={false}>
            Edit
          </ButtonLink>
        }
      />
      <ViewWorkout doc={loaded.doc} units={units} />
    </div>
  );
}
