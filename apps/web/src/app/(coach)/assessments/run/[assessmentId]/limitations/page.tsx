import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { loadAssessmentFlags } from '@/lib/client-flag-rows';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { LimitationsStep } from '../../../../clients/[clientId]/assessments/limitations-step';
import { PERSON_RUN_PATHS } from '../../../../clients/[clientId]/assessments/links';
import { loadPersonAssessment } from '../../load';

export async function generateMetadata({ params }: { params: Promise<{ assessmentId: string }> }): Promise<Metadata> {
  const a = await loadPersonAssessment((await params).assessmentId, '/limitations');
  return pageTitle('Limitations & injuries', a.personName, 'Assessments');
}

/** The Limitations & injuries step (AS4) for someone not in the app yet: the flags stay with this assessment. */
export default async function PersonLimitationsStepPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  const assessment = await loadPersonAssessment(assessmentId, '/limitations');
  if (assessment.status === 'done') redirect(`${PERSON_RUN_PATHS.base}/${assessment.id}`);
  const { workspaceId } = await requireCoach();
  const flags = await loadAssessmentFlags(await createServerSupabase(), workspaceId, assessment.id);
  return <LimitationsStep who={{ id: null, name: assessment.personName }} paths={PERSON_RUN_PATHS} assessment={assessment} flags={flags} />;
}
