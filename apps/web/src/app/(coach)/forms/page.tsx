import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { loadFormTemplates } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { LibraryTabs } from '../library-tabs';
import { taskClientChoices } from '../clients/[clientId]/tasks-actions';
import { FormsView } from './forms-view';

export const metadata: Metadata = { title: 'Forms · Library' };

/**
 * Library › Forms (board QN1): the questionnaires the coach sends to clients, the ready-made "Initial client interview"
 * first. Desktop shows the open form's outline beside the list.
 */
export default async function FormsPage() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [templates, clients] = await Promise.all([loadFormTemplates(supabase, workspaceId), taskClientChoices()]);
  return <FormsView templates={templates} clients={clients} tabs={<LibraryTabs current="/forms" />} />;
}
