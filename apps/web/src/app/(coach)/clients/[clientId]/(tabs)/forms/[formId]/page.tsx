import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadClientForm } from '@/lib/forms';
import { getClient } from '@/lib/page-data';
import { clientPageTitle } from '@/lib/page-titles';
import { FormsTabView } from '../../../forms-tab/forms-tab-view';
import { loadFormsTab } from '../load';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId, 'Forms');
}

/** One form's answers (board QN8), beside the list on desktop. */
export default async function ClientFormAnswersPage({ params }: { params: Promise<{ clientId: string; formId: string }> }) {
  const { clientId, formId } = await params;
  const client = await getClient(clientId);
  if (!client) notFound();
  const { workspaceId, supabase, forms, templates } = await loadFormsTab(client.id);
  const detail = await loadClientForm(supabase, workspaceId, client.id, formId);
  if (!detail) notFound();
  return (
    <FormsTabView
      client={{ id: client.id, firstName: client.firstName, lastName: client.name.startsWith(client.firstName) ? client.name.slice(client.firstName.length).trim() : '' }}
      forms={forms}
      templates={templates}
      detail={detail}
      readOnly={client.removedAt !== null}
    />
  );
}
