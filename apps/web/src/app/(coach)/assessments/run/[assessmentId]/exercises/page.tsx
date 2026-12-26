import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { checkpointLabels, loadCorrectiveChoices, loadMarks, loadPicks } from '@/lib/assessment-findings';
import { loadAssessmentFlags } from '@/lib/client-flag-rows';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadExercisePrefs } from '@/lib/workouts';
import { ExercisesView } from '../../../../clients/[clientId]/assessments/exercises-view';
import { PERSON_RUN_PATHS, firstNameOf } from '../../../../clients/[clientId]/assessments/links';
import { loadPersonAssessment } from '../../load';

export async function generateMetadata({ params }: { params: Promise<{ assessmentId: string }> }): Promise<Metadata> {
  const a = await loadPersonAssessment((await params).assessmentId, '/exercises');
  return pageTitle('Suggested workout', a.personName, 'Assessments');
}

/**
 * Suggested workout (Final A) for someone not in the app yet: the same screen as a client's, kept with the assessment.
 * Once the assessment is on a client page, this address goes to that client's (loadPersonAssessment).
 */
export default async function PersonExercisesPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  const assessment = await loadPersonAssessment(assessmentId, '/exercises');
  const { workspaceId, unitPrefs: units } = await requireCoach();
  const supabase = await createServerSupabase();
  const [{ marks }, picks, choices, prefs, flags] = await Promise.all([
    loadMarks(supabase, workspaceId, assessment.id),
    loadPicks(supabase, workspaceId, assessment.id),
    loadCorrectiveChoices(supabase, workspaceId),
    loadExercisePrefs(supabase, workspaceId),
    loadAssessmentFlags(supabase, workspaceId, assessment.id),
  ]);
  return (
    <ExercisesView
      key={assessment.id}
      client={{ id: assessment.id, name: assessment.personName, firstName: firstNameOf(assessment.personName) }}
      paths={PERSON_RUN_PATHS}
      assessment={assessment}
      marks={marks}
      savedPicks={picks.saved ? picks.picks : null}
      coach={choices.coach}
      builtins={choices.builtins}
      labels={checkpointLabels(assessment.tests.map((t) => t.definition))}
      current
      units={units}
      workspaceId={workspaceId}
      prefs={prefs}
      flags={flags}
    />
  );
}
