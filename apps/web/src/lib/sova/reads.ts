import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, diffDays, isMissed, isWaiting, localDateOf, QUIET_DAYS, workoutWord, type Database, type IsoDate } from '@caltracker/shared';
import { MESSAGES_READ, type SovaClient, type SovaMessage, type SovaReads, type SovaWeek } from './tools';

// Sova's reads in the browser, with the coach's own token (RLS and the two-step rule apply), every query scoped to the
// workspace the proxy's status named. Only names, dates, counts and message text: never photos, documents, phone
// numbers or emails (G8).
// Only through the assistant_read_* functions (migration 20261231230000), never a table: the database leaves out every
// client who switched the assistant off, so no read here can forget to. Nothing is kept between reads.

type Db = SupabaseClient<Database>;

/** How far back finished workouts are read. */
const LOOK_BACK_DAYS = 31;
/** assistant_read_week's answer for a client who switched the assistant off, or left. */
const NOT_ALLOWED = '42501';

/** Between the reasons in one "who needs me" line. */
const REASONS = ' · ';
const whenWord = (days: number) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

const fullName = (p: { first_name: string | null; last_name: string | null }) => `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Client';
const byName = (a: SovaClient, b: SovaClient) => a.name.localeCompare(b.name);

/** `today` is the coach's own day; `timeZone` theirs (the browser's own when left out), so both count the same days. */
export function supabaseReads(supabase: Db, workspaceId: string, today: IsoDate, timeZone?: string): SovaReads {
  const dayOf = (instant: string): IsoDate => localDateOf(instant, timeZone);
  const daysSince = (instant: string) => diffDays(dayOf(instant), today);
  const allowed = async () => {
    const { data, error } = await supabase.rpc('assistant_read_clients', { p_workspace: workspaceId }, { get: true });
    if (error) throw new Error('clients');
    return data.map((c) => ({ id: c.client_id, name: fullName(c), joinedAt: c.joined_at })).sort(byName);
  };

  const inbox = () => supabase.rpc('assistant_read_inbox', { p_workspace: workspaceId }, { get: true });
  // The newest message may be the coach's own (an automation): then its day is not the client's.
  const wrote = (row: { last_message_at: string; last_from_client: boolean; unread: number }) =>
    row.last_from_client ? `Sent a message ${whenWord(daysSince(row.last_message_at))}` : `${row.unread} unread message${row.unread === 1 ? '' : 's'}`;

  return {
    clients: async (): Promise<SovaClient[]> => (await allowed()).map(({ id, name }) => ({ id, name })),
    async off() {
      const { data, error } = await supabase.rpc('assistant_clients_off', { p_workspace: workspaceId }, { get: true });
      if (error) throw new Error('off');
      return data.map((c) => ({ id: c.client_id, name: fullName(c) })).sort(byName);
    },
    async needs() {
      const since = new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString();
      const [list, logs, mail] = await Promise.all([
        allowed(),
        supabase.rpc('assistant_read_finished', { p_workspace: workspaceId, p_since: since }, { get: true }),
        inbox(),
      ]);
      if (logs.error) throw new Error('needs');
      const last = new Map<string, string>();
      for (const l of logs.data) if (!last.has(l.client_id) || last.get(l.client_id)! < l.finished_at) last.set(l.client_id, l.finished_at);
      // Days without a finished workout, for those who have gone too long. Null: none in the days read.
      const idle = list.flatMap((c) => {
        const at = last.get(c.id);
        const days = at ? daysSince(at) : null;
        const joined = daysSince(c.joinedAt);
        if ((days ?? joined) < QUIET_DAYS) return [];
        const fresh = days === null && joined < 30;
        return [{ id: c.id, joinedOn: dayOf(c.joinedAt), rank: days ?? (fresh ? joined : 1000), reason: days !== null ? `No workout for ${days} days` : fresh ? 'No workout yet' : 'No workout for 30+ days' }];
      });
      // Only for a client who missed a workout in the last 7 days: with nothing scheduled, nothing was skipped.
      const gone = new Set<string>();
      const skipped = new Map<string, { rank: number; reason: string }>();
      await Promise.all(
        idle.map(async ({ id, joinedOn, rank, reason }) => {
          const { data, error } = await supabase.rpc('assistant_read_week', { p_workspace: workspaceId, p_client: id, p_from: addDays(today, -6), p_to: today }, { get: true });
          // Switched off since the list was read: nothing about them is used.
          if (error?.code === NOT_ALLOWED) gone.add(id);
          else if (error) throw new Error('needs');
          else if (data.some((w) => isMissed({ scheduledOn: w.scheduled_on, leftUndone: w.left_undone }, today, joinedOn))) skipped.set(id, { rank, reason });
        }),
      );
      // The inbox only adds to the list: without it the list still answers.
      const unread = new Map<string, string>();
      for (const row of mail.error ? [] : mail.data) if (row.unread > 0 && row.last_message_at) unread.set(row.client_id, wrote(row));
      return list
        .filter((c) => !gone.has(c.id) && (skipped.has(c.id) || unread.has(c.id)))
        .sort((a, b) => (skipped.get(b.id)?.rank ?? 0) - (skipped.get(a.id)?.rank ?? 0))
        .map((c) => ({ clientId: c.id, reason: [skipped.get(c.id)?.reason, unread.get(c.id)].filter(Boolean).join(REASONS) }));
    },
    async waiting() {
      const [list, { data, error }] = await Promise.all([allowed(), inbox()]);
      // Not knowing is not "nobody is waiting".
      if (error) throw new Error('waiting');
      return data
        .filter((r) => list.some((c) => c.id === r.client_id) && r.last_message_at && isWaiting({ unread: r.unread, clientWroteLast: r.last_from_client, daysSinceLast: daysSince(r.last_message_at) }))
        .sort((a, b) => Date.parse(a.last_message_at) - Date.parse(b.last_message_at))
        .map((r) => ({ clientId: r.client_id, reason: wrote(r) }));
    },
    async week(clientId): Promise<SovaWeek> {
      const since = new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString();
      const [{ data, error }, finished, recent, list] = await Promise.all([
        supabase.rpc('assistant_read_week', { p_workspace: workspaceId, p_client: clientId, p_from: addDays(today, -6), p_to: today }, { get: true }),
        supabase.rpc('assistant_read_finished', { p_workspace: workspaceId, p_since: since }, { get: true }),
        supabase.rpc('assistant_read_messages', { p_workspace: workspaceId, p_client: clientId, p_limit: MESSAGES_READ }, { get: true }),
        allowed(),
      ]);
      const client = list.find((c) => c.id === clientId);
      // Not on the list: switched off, or left, since the week was read.
      if (error || !client) throw new Error('week');
      const joinedOn = dayOf(client.joinedAt);
      const workouts = data.map((w) => ({ on: w.scheduled_on, name: w.name, status: workoutWord({ scheduledOn: w.scheduled_on, done: w.done, leftUndone: w.left_undone }, today, joinedOn) }));
      const week: SovaWeek = { planned: workouts.length, done: workouts.filter((w) => w.status === 'done').length, missed: workouts.filter((w) => w.status === 'missed').length, workouts };
      // The two extra numbers are tiles: without them the week still answers.
      if (!finished.error) {
        const last = finished.data.filter((l) => l.client_id === clientId).map((l) => l.finished_at).sort().at(-1);
        week.lastTrained = last ? daysSince(last) : null;
      }
      if (!recent.error) week.messages = recent.data.filter((m) => dayOf(m.sent_at) >= addDays(today, -6)).length;
      return week;
    },
    async messages(clientId): Promise<SovaMessage[]> {
      const { data, error } = await supabase.rpc('assistant_read_messages', { p_workspace: workspaceId, p_client: clientId, p_limit: MESSAGES_READ }, { get: true });
      if (error) throw new Error('messages');
      // Text only: photos are never read.
      return data.filter((m) => m.body.trim() !== '').map((m) => ({ from: m.from_client ? 'client' : 'coach', at: m.sent_at, text: m.body }));
    },
  };
}
