import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { loadFormTemplates, loadUnlinkedForms } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { LibraryTabs } from '../library-tabs';
import { formClientChoices } from './filled/actions';
import { FormsView } from './forms-view';

export const metadata: Metadata = { title: 'Forms · Library' };

/**
 * Library › Forms (boards QN1, QN10): Templates, the questionnaires the coach sends (the ready-made "Initial client
 * interview" first; desktop shows the open one's outline beside the list), and Filled, the ones he filled in himself
 * for someone who isn't a client yet.
 */
export default async function FormsPage() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [templates, filled, clients] = await Promise.all([loadFormTemplates(supabase, workspaceId), loadUnlinkedForms(supabase, workspaceId), formClientChoices()]);
  return <FormsView templates={templates} filled={filled} clients={clients} tabs={<LibraryTabs current="/forms" />} />;
}
