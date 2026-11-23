import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { loadClientFlags } from '@/lib/client-flag-rows';
import { getClient } from '@/lib/page-data';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { LimitationsStep } from '../../limitations-step';
import { clientRunPaths } from '../../links';
import { loadAssessment } from '../../load';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  const client = await getClient((await params).clientId);
  return client ? pageTitle('Limitations & injuries', client.name, 'Clients') : pageTitle(null);
}

/**
 * The run's Limitations & injuries step (AS4) for a client: their own flags, the same rows as the client page's tab.
 * A finished assessment (or a removed client's) goes to its report.
 */
export default async function AssessmentLimitationsStepPage({ params }: { params: Promise<{ clientId: string; assessmentId: string }> }) {
  const { clientId, assessmentId } = await params;
  const { workspaceId } = await requireCoach();
  const client = await getClient(clientId);
  if (!client || !UUID.test(assessmentId)) notFound();
  const supabase = await createServerSupabase();
  const [assessment, flags] = await Promise.all([
    loadAssessment(supabase, workspaceId, client.id, assessmentId),
    loadClientFlags(supabase, workspaceId, [client.id]),
  ]);
  if (!assessment) notFound();
  const paths = clientRunPaths(client.id, client.name);
  if (assessment.status === 'done' || client.removedAt !== null) redirect(`${paths.base}/${assessment.id}`);
  return <LimitationsStep who={{ id: client.id, name: client.name }} paths={paths} assessment={assessment} flags={flags.get(client.id) ?? []} />;
}
