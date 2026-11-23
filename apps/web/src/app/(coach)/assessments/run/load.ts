import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadAssessment, type AssessmentDetail } from '../../clients/[clientId]/assessments/load';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An in-person assessment not linked to a client yet (AS4), under the coach's session (RLS: the workspace's coaches
 * only). Once it is on a client page, its old address goes there instead; anything else is not found.
 */
export const loadPersonAssessment = cache(async (assessmentId: string, rest = ''): Promise<AssessmentDetail & { personName: string }> => {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(assessmentId)) notFound();
  const supabase = await createServerSupabase();
  const assessment = await loadAssessment(supabase, workspaceId, null, assessmentId);
  if (assessment && assessment.personName !== null) return { ...assessment, personName: assessment.personName };
  const { data } = await supabase.from('assessments').select('client_id').eq('id', assessmentId).eq('workspace_id', workspaceId).maybeSingle();
  if (data?.client_id) redirect(`/clients/${data.client_id}/assessments/${assessmentId}${rest}`);
  notFound();
});
