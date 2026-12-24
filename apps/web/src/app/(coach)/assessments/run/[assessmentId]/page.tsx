import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SLOT_LABELS } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadAssessmentFlags } from '@/lib/client-flag-rows';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { PERSON_RUN_PATHS } from '../../../clients/[clientId]/assessments/links';
import { RunView } from '../../../clients/[clientId]/assessments/run-view';
import { ReportBodyMap, ReportPriorities, ReportSuggestedWorkout } from '../../../clients/[clientId]/assessments/step2-slots';
import { SummaryView } from '../../../clients/[clientId]/assessments/summary-view';
import { PersonLimitationsCard } from '../../person-limitations-card';
import { AddToClientButton } from '../../in-person/add-to-client';
import { loadAddToClientChoices } from '../../in-person/load';
import { loadPersonAssessment } from '../load';

export async function generateMetadata({ params }: { params: Promise<{ assessmentId: string }> }): Promise<Metadata> {
  const a = await loadPersonAssessment((await params).assessmentId);
  return pageTitle(SLOT_LABELS[a.slot], a.personName, 'Assessments');
}

/**
 * An assessment run for someone not in the app yet (AS4): the same run screens as a client's, under their name. Once
 * finished, its report (score, findings, limitations and injuries) with "Add to client" (AS5).
 */
export default async function PersonAssessmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ assessmentId }, query] = await Promise.all([params, searchParams]);
  const assessment = await loadPersonAssessment(assessmentId);
  const who = { id: assessment.id, name: assessment.personName };
  const paths = PERSON_RUN_PATHS;
  if (assessment.status === 'done') {
    const { workspaceId } = await requireCoach();
    const supabase = await createServerSupabase();
    const [flags, choices] = await Promise.all([loadAssessmentFlags(supabase, workspaceId, assessment.id), loadAddToClientChoices()]);
    const slot = { clientId: assessment.id, assessment, base: paths.base };
    return (
      <SummaryView
        client={who}
        paths={paths}
        assessment={assessment}
        slots={{
          priorities: <ReportPriorities {...slot} />,
          bodyMap: <ReportBodyMap {...slot} />,
          suggestedWorkout: <ReportSuggestedWorkout {...slot} />,
          limitations: <PersonLimitationsCard assessmentId={assessment.id} personName={assessment.personName} flags={flags} />,
          actions: (
            <AddToClientButton
              person={{ name: assessment.personName, assessments: [{ id: assessment.id, assessedOn: assessment.assessedOn, status: assessment.status }], forms: [] }}
              clients={choices.clients}
              size="compact"
            />
          ),
        }}
      />
    );
  }
  const test = typeof query.test === 'string' && /^\d{1,2}$/.test(query.test) ? Number(query.test) : null;
  if (test === null && assessment.tests.length > 0 && assessment.tests.every((t) => t.entry.status !== 'pending')) {
    redirect(`${paths.base}/${assessment.id}/limitations`);
  }
  return <RunView client={who} paths={paths} assessment={assessment} testFromUrl={test} renderId={crypto.randomUUID()} />;
}
