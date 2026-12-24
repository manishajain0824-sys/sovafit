import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { checkpointLabels, loadCorrectiveChoices, loadMarks, loadPicks } from '@/lib/assessment-findings';
import { getClient } from '@/lib/page-data';
import { loadClientFlags } from '@/lib/client-flag-rows';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadExercisePrefs } from '@/lib/workouts';
import { ExercisesView } from '../../exercises-view';
import { clientRunPaths } from '../../links';
import { loadAssessment } from '../../load';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(clientId: string, assessmentId: string) {
  const { workspaceId, unitPrefs: units } = await requireCoach();
  const client = await getClient(clientId);
  if (!client || !UUID.test(assessmentId)) return null;
  const supabase = await createServerSupabase();
  const assessment = await loadAssessment(supabase, workspaceId, client.id, assessmentId);
  if (!assessment) return null;
  const [{ marks }, picks, choices, prefs, flags] = await Promise.all([
    loadMarks(supabase, workspaceId, assessment.id),
    loadPicks(supabase, workspaceId, assessment.id),
    loadCorrectiveChoices(supabase, workspaceId),
    loadExercisePrefs(supabase, workspaceId),
    loadClientFlags(supabase, workspaceId, [client.id], { openOnly: true }),
  ]);
  return { client, assessment, marks, picks, choices, prefs, flags: flags.get(client.id) ?? [], units, workspaceId };
}

export async function generateMetadata({ params }: { params: Promise<{ clientId: string; assessmentId: string }> }): Promise<Metadata> {
  const { clientId, assessmentId } = await params;
  const loaded = await load(clientId, assessmentId);
  return loaded ? pageTitle('Suggested workout', loaded.client.name, 'Clients') : pageTitle(null);
}

/**
 * Suggested workout (Final A), the step after Findings. Picks can change while the client is current
 * (also after finishing: they remake the workout); a removed client's are read-only.
 */
export default async function ExercisesPage({ params }: { params: Promise<{ clientId: string; assessmentId: string }> }) {
  const { clientId, assessmentId } = await params;
  const loaded = await load(clientId, assessmentId);
  if (!loaded) notFound();
  const { client, assessment, marks, picks, choices, prefs, flags, units, workspaceId } = loaded;
  return (
    <ExercisesView
      key={assessment.id}
      client={{ id: client.id, name: client.name, firstName: client.firstName }}
      paths={clientRunPaths(client.id, client.name)}
      assessment={assessment}
      marks={marks}
      savedPicks={picks.saved ? picks.picks : null}
      coach={choices.coach}
      builtins={choices.builtins}
      labels={checkpointLabels(assessment.tests.map((t) => t.definition))}
      current={client.removedAt === null}
      units={units}
      workspaceId={workspaceId}
      prefs={prefs}
      flags={flags}
    />
  );
}
