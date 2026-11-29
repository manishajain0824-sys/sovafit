import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { Card } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { getClient } from '@/lib/page-data';
import { clientPageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { RemoveClientButton } from '../../../row-actions';
import pageStyles from '../../client-page.module.css';
import styles from './settings.module.css';
import { WorkoutSwapCard } from './workout-swap-card';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId, 'Settings');
}

/**
 * Settings for one client: Training (let them swap today's workout or build their own; approved swap mockup), then
 * Remove client (their history stays under Past clients). A past client's page shows only how they were removed.
 */
export default async function ClientSettingsPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const { workspaceId } = await requireCoach();
  const client = await getClient(clientId);
  if (!client) notFound();

  // No row yet means off (the default).
  let allowSwap = false;
  if (!client.removedAt) {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase
      .from('client_settings')
      .select('allow_workout_swap')
      .eq('workspace_id', workspaceId)
      .eq('user_id', client.id)
      .maybeSingle();
    if (error) throw new Error(`Could not load the client's settings: ${error.message}`);
    allowSwap = data?.allow_workout_swap ?? false;
  }

  return (
    <section className={styles.stack} aria-labelledby="settings-heading">
      <h2 id="settings-heading" tabIndex={-1} className={pageStyles.heading}>Settings</h2>
      {client.removedAt ? null : <WorkoutSwapCard clientId={client.id} firstName={client.firstName} initial={allowSwap} />}
      <Card className={pageStyles.card} aria-labelledby="remove-heading">
        <h3 id="remove-heading" className={styles.title}>Remove client</h3>
        {client.removedAt ? (
          <p className={pageStyles.body}>
            {client.firstName} was removed on <LocalDate iso={client.removedAt} />. Their history stays here, read-only. Invite them again
            from Clients to bring everything back.
          </p>
        ) : (
          <>
            <p className={pageStyles.body}>
              {client.firstName} loses access to your workouts, messages and community. Their history stays under Past clients, and
              inviting them again brings everything back.
            </p>
            <div className={pageStyles.actions}>
              <RemoveClientButton userId={client.id} name={client.name} focusAfterId="settings-heading" />
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
