import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { localToday } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadClientOverview } from '@/lib/client-overview';
import { getClientWithDetails } from '@/lib/page-data';
import { clientPageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import { LiveRefresh } from '@/components/live-refresh';
import { renderTime } from '@/lib/live-refresh';
import { OverviewView } from '../overview/overview-view';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return clientPageTitle((await params).clientId);
}

type Query = Record<string, string | string[] | undefined>;

/**
 * Links made before the tabs still land where they meant to: ?scan=1 on Body; ?assign, ?month and the calendar's
 * own ?view= and ?from= (the 1-, 2- and 4-week views) on Training, with all of them kept.
 */
function oldLinkTarget(clientId: string, query: Query): string | null {
  const keep = (keys: string[]) => {
    const p = new URLSearchParams();
    for (const k of keys) {
      const v = query[k];
      if (typeof v === 'string') p.set(k, v);
    }
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  if (query.scan !== undefined) return `/clients/${clientId}/metrics${keep(['scan'])}`;
  const training = ['month', 'view', 'from'];
  // ?assign=1 was Home's old Assign link: it still lands on Training (no dialog opens by itself any more).
  if (query.assign !== undefined || training.some((k) => query[k] !== undefined)) return `/clients/${clientId}/training${keep(training)}`;
  return null;
}

export default async function ClientOverviewPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<Query> }) {
  const { workspaceId, units, userId } = await requireCoach();
  const [{ clientId }, query, supabase] = await Promise.all([params, searchParams, createServerSupabase()]);
  // An old link only needs the client check before it moves on: none of the Overview's reads go out for it.
  const target = oldLinkTarget(clientId, query);
  if (target) {
    if (!(await getClientWithDetails(clientId))) notFound();
    redirect(target);
  }
  // The Overview's reads go out alongside the client check (getClientWithDetails, request-cached, shared with the
  // layout), not after it; a non-client still gets "not found" (loadClientOverview gives null then).
  const [loaded, data] = await Promise.all([
    getClientWithDetails(clientId),
    loadClientOverview(supabase, workspaceId, clientId, getClientWithDetails(clientId), localToday('UTC')),
  ]);
  if (!loaded || !data) notFound();
  const { client } = loaded;
  return (
    <>
      {/* The Today card follows a session as it starts, moves on and finishes. */}
      {/* …and the Tasks card follows the client ticking tasks (board TK3: "Luca will see it"). */}
      {client.removedAt === null ? (
        <LiveRefresh
          on={[
            { table: 'workout_logs', filter: `client_id=eq.${client.id}` },
            { table: 'client_task_completions', filter: `client_id=eq.${client.id}` },
            // An undo deletes a completion (Realtime can't filter deletes), so it moves the task's updated_at instead.
            { table: 'client_tasks', filter: `client_id=eq.${client.id}` },
            // A form the client sends shows in Updates at once.
            { table: 'client_forms', filter: `client_id=eq.${client.id}` },
          ]}
          renderedAt={renderTime()}
        />
      ) : null}
      <OverviewView data={data} clientName={client.name} units={units} coachId={userId} readOnly={client.removedAt !== null} />
    </>
  );
}
