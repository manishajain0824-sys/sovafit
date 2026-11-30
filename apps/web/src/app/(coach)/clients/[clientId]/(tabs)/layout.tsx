import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { PausedNotice } from '@/components/billing/paused-notice';
import { signAvatarThumbs } from '@/lib/avatar-url';
import { requireCoach } from '@/lib/auth';
import { getBilling, isClientPaused, longDate } from '@/lib/billing';
import { getClient } from '@/lib/page-data';
import { createServerSupabase } from '@/lib/supabase/server';
import { ClientHeader } from '../client-header';
import { ClientTabs } from '../client-tabs';
import styles from '../client-page.module.css';

/**
 * The client page's frame: one bar (back to Clients, the client's photo or initials and name, Message, and "⋯" with Client
 * settings and Remove client), then the tabs (Overview, Training, Metrics, Food, Documents). On a phone the bar and the
 * tabs stay at the top while the page scrolls. Each tab is its own page below this layout; Settings keeps its own
 * address (/settings), opened from "⋯".
 */
export default async function ClientTabsLayout({ children, params }: { children: ReactNode; params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const client = await getClient(clientId);
  if (!client) notFound();
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [avatarUrl, billing] = await Promise.all([
    // The client's own photo (set in the app), or initials.
    client.avatarPath ? signAvatarThumbs(supabase, [client]).then((urls) => urls[client.id] ?? null) : null,
    // Coach billing step 4: a paused client's page says so (nothing while billing is not enforced). The same request's
    // coach layout reads it too: one call between them (getBilling).
    client.removedAt === null ? getBilling(workspaceId) : null,
  ]);
  const paused = billing ? await isClientPaused(supabase, workspaceId, client.id, billing) : false;

  return (
    <div className={styles.page}>
      {/* data-overlay-edge: while stuck on a phone, open ⋯ menus keep below it (menu-placement.ts). */}
      <div className={styles.sticky} data-testid="client-sticky" data-overlay-edge="top">
        <ClientHeader client={{ id: client.id, name: client.name, firstName: client.firstName, removedAt: client.removedAt, avatarUrl }} />
        <ClientTabs clientId={client.id} />
      </div>
      <div className={styles.panel}>
        {paused && billing ? (
          <PausedNotice
            firstName={client.firstName}
            nextChoiceOn={!billing.choiceFree && billing.nextChoiceAt ? longDate(billing.nextChoiceAt) : null}
            lockedOut={billing.clientsLockedOut}
          />
        ) : null}
        {children}
      </div>
    </div>
  );
}
