import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ParentBackLink } from '@/components/back-link';
import { requireCoach } from '@/lib/auth';
import { metricsTabHref } from '@/lib/metrics-paths';
import { getClient } from '@/lib/page-data';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadProgress } from '../../../progress/load';
import { loadMetricDefinition, loadMetricEntries, metricKeyFromPath } from '../../load';
import { MetricDetail } from './metric-detail';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string; metricKey: string }> }): Promise<Metadata> {
  const { clientId, metricKey } = await params;
  const [{ workspaceId }, client] = await Promise.all([requireCoach(), getClient(clientId)]);
  const key = metricKeyFromPath(metricKey);
  const def = client && key ? await loadMetricDefinition(await createServerSupabase(), workspaceId, key, client.id) : null;
  if (!client || !def) return pageTitle('Not found');
  return pageTitle(def.longLabel, client.name, 'Clients');
}

/**
 * One body metric for a client (Metrics › Body): the latest value, a chart over 3 months / 1 year / all (?range=), and
 * every entry, newest first. The coach edits typed-in values (theirs and the client's) and deletes any Metrics value
 * (Apple Health ones too, without Edit); scan values open their printout.
 */
export default async function BodyMetricPage({ params }: { params: Promise<{ clientId: string; metricKey: string }> }) {
  const { workspaceId, units } = await requireCoach();
  const { clientId, metricKey } = await params;
  const client = await getClient(clientId);
  if (!client) notFound();
  const supabase = await createServerSupabase();
  // A custom metric's address is /metrics/body/custom:<uuid> (the colon may arrive encoded).
  const key = metricKeyFromPath(metricKey);
  const def = key ? await loadMetricDefinition(supabase, workspaceId, key, client.id) : null;
  if (!def) notFound();
  const [entries, progress] = await Promise.all([
    loadMetricEntries(supabase, workspaceId, client.id, def.key),
    // Scan printouts (signed links), for "View printout" on scan values.
    def.sources.includes('inbody_scan') ? loadProgress(supabase, workspaceId, client.id) : null,
  ]);
  const printouts = Object.fromEntries((progress?.scans ?? []).flatMap((s) => (s.printoutUrl ? [[s.id, s.printoutUrl]] : [])));
  return (
    <MetricDetail
        back={<ParentBackLink href={metricsTabHref(client.id)} label={`${client.firstName || client.name}’s metrics`} />}
        client={{ id: client.id, firstName: client.firstName }}
        metric={def}
        units={units}
        entries={entries}
        printouts={printouts}
        readOnly={client.removedAt !== null}
    />
  );
}
