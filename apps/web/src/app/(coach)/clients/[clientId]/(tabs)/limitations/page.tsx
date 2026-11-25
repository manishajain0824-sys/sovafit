import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cycleView, observedFindings } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { getClient } from '@/lib/page-data';
import { loadClientFlags } from '@/lib/client-flag-rows';
import { clientPageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { held } from '@/lib/after-gate';
import { isClientId } from '../../client';
import { loadAssessment, loadCycles, loadInitialKeys, loadLibrary, loadTemplates } from '../../assessments/load';
import { LimitationsView } from '../../assessments/limitations-view';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId, 'Limitations & injuries');
}

/**
 * "Limitations & injuries" (board AS1): the assessment cycle card (Initial → Retest 1 → optional Retest 2, + New
 * cycle), the newest finished assessment's findings, and the client's flags (the same card as on the Overview).
 */
export default async function ClientLimitationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await requireCoach();
  const [{ clientId }, supabase] = await Promise.all([params, createServerSupabase()]);
  // The tab's reads go out alongside the client check rather than after it (held: a non-client still gets "not found",
  // never an error from these reads).
  const [client, reads] = await Promise.all([
    getClient(clientId),
    isClientId(clientId)
      ? held(
          Promise.all([
            loadCycles(supabase, workspaceId, clientId),
            loadLibrary(supabase),
            loadTemplates(supabase, workspaceId),
            loadClientFlags(supabase, workspaceId, [clientId]),
          ]),
        )
      : null,
  ]);
  if (!client || !reads) notFound();
  const [cycles, library, templates, flags] = reads();
  const view = cycleView(cycles);
  const [latest, initialKeys] = await Promise.all([
    // The tab doesn't show who did it, so no second read for the coach's name.
    view.latestDone ? loadAssessment(supabase, workspaceId, client.id, view.latestDone.id, { coachName: false }) : null,
    view.current ? loadInitialKeys(supabase, workspaceId, view.current.id) : [],
  ]);
  const findings = latest ? observedFindings(latest.tests.map((t) => ({ definition: t.definition, status: t.entry.status, results: t.entry.results }))) : [];
  return (
    <LimitationsView
      client={{ id: client.id, name: client.name, firstName: client.firstName }}
      cycles={cycles}
      library={library}
      templates={templates}
      initialKeys={initialKeys}
      latest={latest ? { id: latest.id, slot: latest.slot, assessedOn: latest.assessedOn } : null}
      findings={findings}
      flags={flags.get(client.id) ?? []}
      readOnly={client.removedAt !== null}
      // ?start=1 (Home › Needs attention, AS6): open "Start" for the slot that is due.
      autoStart={(await searchParams).start === '1'}
    />
  );
}
