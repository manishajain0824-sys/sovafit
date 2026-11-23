import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LiveRefresh } from '@/components/live-refresh';
import { renderTime } from '@/lib/live-refresh';
import { getClient } from '@/lib/page-data';
import { clientPageTitle } from '@/lib/page-titles';
import { FormsTabView } from '../../forms-tab/forms-tab-view';
import { loadFormsTab } from './load';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId, 'Forms');
}

/** The client's Forms tab (board QN5): forms waiting for them, submitted ones, and Send form. */
export default async function ClientFormsPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const client = await getClient(clientId);
  if (!client) notFound();
  const { forms, templates } = await loadFormsTab(client.id);
  return (
    <>
      {client.removedAt === null ? <LiveRefresh on={[{ table: 'client_forms', filter: `client_id=eq.${client.id}` }]} renderedAt={renderTime()} /> : null}
      <FormsTabView
        client={{ id: client.id, firstName: client.firstName, lastName: client.name.startsWith(client.firstName) ? client.name.slice(client.firstName.length).trim() : '' }}
        forms={forms}
        templates={templates}
        detail={null}
        readOnly={client.removedAt !== null}
      />
    </>
  );
}
