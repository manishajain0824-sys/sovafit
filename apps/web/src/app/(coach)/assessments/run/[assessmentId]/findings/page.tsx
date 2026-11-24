import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { checkpointLabels, loadMarks } from '@/lib/assessment-findings';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { FindingsView } from '../../../../clients/[clientId]/assessments/findings-view';
import { PERSON_RUN_PATHS } from '../../../../clients/[clientId]/assessments/links';
import { loadPersonAssessment } from '../../load';

export async function generateMetadata({ params }: { params: Promise<{ assessmentId: string }> }): Promise<Metadata> {
  const a = await loadPersonAssessment((await params).assessmentId, '/findings');
  return pageTitle('Findings', a.personName, 'Assessments');
}

/** Findings (AS4) for someone not in the app yet: the same review as a client's; "Finish assessment" ends it here. */
export default async function PersonFindingsPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  const assessment = await loadPersonAssessment(assessmentId, '/findings');
  const { workspaceId } = await requireCoach();
  const { marks, checks } = await loadMarks(await createServerSupabase(), workspaceId, assessment.id);
  return (
    <FindingsView
      key={assessment.id}
      client={{ id: assessment.id, name: assessment.personName }}
      paths={PERSON_RUN_PATHS}
      assessment={assessment}
      initialMarks={marks}
      initialChecks={checks}
      labels={checkpointLabels(assessment.tests.map((t) => t.definition))}
      editable={assessment.status === 'draft'}
    />
  );
}
