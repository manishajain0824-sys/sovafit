import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadLibrary, loadTemplates } from '../../clients/[clientId]/assessments/load';
import { ClientsTab } from '../clients-tab';
import { loadClientAssessments } from '../data';
import { AssessmentsTop } from '../top';
import styles from '../assessments.module.css';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

export const metadata: Metadata = { title: 'Assessments' };

/**
 * Assessments (boards AS1–AS3): "Run an assessment" for a client or someone not in the app yet, then Clients (where
 * each client is with their assessments, what needs doing first), In person, Corrective and Forms.
 */
export default async function AssessmentsPage() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [clients, library, templates] = await Promise.all([loadClientAssessments(), loadLibrary(supabase), loadTemplates(supabase, workspaceId)]);
  return (
    <div className={styles.page}>
      <PageHeader title="Assessments" action={<NotificationBell placement="phone" />} />
      <AssessmentsTop current="clients" />
      <ClientsTab clients={clients} library={library} templates={templates} />
    </div>
  );
}
