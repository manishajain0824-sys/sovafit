import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { loadFormPins } from '@/lib/form-pins';
import { loadFormTemplates, loadUnlinkedForms } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { AssessmentsTop } from '../top';
import { formClientChoices } from './filled/actions';
import { FormsView } from './forms-view';

export const metadata: Metadata = { title: 'Forms · Assessments' };

/**
 * Assessments › Forms (boards QN1, QN10; moved from Library in AS3): Templates, the questionnaires the coach sends (the ready-made "Initial client
 * interview" first; desktop shows the open one's outline beside the list), and Filled, the ones he filled in himself
 * for someone who isn't a client yet.
 */
export default async function FormsPage() {
  const { workspaceId, userId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [templates, filled, clients, pins] = await Promise.all([
    loadFormTemplates(supabase, workspaceId),
    loadUnlinkedForms(supabase, workspaceId),
    formClientChoices(),
    loadFormPins(supabase, workspaceId, userId),
  ]);
  return <FormsView templates={templates} filled={filled} clients={clients} pins={pins} tabs={<AssessmentsTop current="forms" />} />;
}
