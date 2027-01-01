import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, diffDays, type Database, type IsoDate } from '@caltracker/shared';
import { MESSAGES_READ, type SovaClient, type SovaMessage, type SovaReads, type SovaWeek } from './tools';

// Sova's reads in the browser, with the coach's own token (RLS and the two-step rule apply), every query scoped to the
// workspace the proxy's status named. Only names, dates, counts and message text: never photos, documents, phone
// numbers or emails (G8).
// Only through the assistant_read_* functions (migration 20261231230000), never a table: the database leaves out every
// client who switched the assistant off, so no read here can forget to. Nothing is kept between reads.

type Db = SupabaseClient<Database>;

const NO_WORKOUT_DAYS = 5;
const MAX_NEEDS = 5;

const dayOf = (instant: string): IsoDate => instant.slice(0, 10);
const whenWord = (days: number) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

const fullName = (p: { first_name: string | null; last_name: string | null }) => `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Client';
const byName = (a: SovaClient, b: SovaClient) => a.name.localeCompare(b.name);

export function supabaseReads(supabase: Db, workspaceId: string, today: IsoDate): SovaReads {
  const allowed = async () => {
    const { data, error } = await supabase.rpc('assistant_read_clients', { p_workspace: workspaceId }, { get: true });
    if (error) throw new Error('clients');
    return data.map((c) => ({ id: c.client_id, name: fullName(c), joinedAt: c.joined_at })).sort(byName);
  };

  return {
    clients: async (): Promise<SovaClient[]> => (await allowed()).map(({ id, name }) => ({ id, name })),
    async off() {
      const { data, error } = await supabase.rpc('assistant_clients_off', { p_workspace: workspaceId }, { get: true });
      if (error) throw new Error('off');
      return data.map((c) => ({ id: c.client_id, name: fullName(c) })).sort(byName);
    },
    async needs() {
      const since = new Date(Date.now() - 31 * 86_400_000).toISOString();
      const [list, logs, inbox] = await Promise.all([
        allowed(),
        supabase.rpc('assistant_read_finished', { p_workspace: workspaceId, p_since: since }, { get: true }),
        supabase.rpc('assistant_read_inbox', { p_workspace: workspaceId }, { get: true }),
      ]);
      if (logs.error) throw new Error('needs');
      const last = new Map<string, string>();
      for (const l of logs.data) if (!last.has(l.client_id) || last.get(l.client_id)! < l.finished_at) last.set(l.client_id, l.finished_at);
      const out: { clientId: string; reason: string; rank: number }[] = [];
      for (const c of list) {
        const at = last.get(c.id);
        const days = at ? diffDays(dayOf(at), today) : null;
        if (days === null && diffDays(dayOf(c.joinedAt), today) >= NO_WORKOUT_DAYS) out.push({ clientId: c.id, reason: 'No workout for 30+ days', rank: 1000 });
        else if (days !== null && days >= NO_WORKOUT_DAYS) out.push({ clientId: c.id, reason: `No workout for ${days} days`, rank: days });
      }
      // The inbox only adds to the list: without it the list still answers.
      for (const row of inbox.error ? [] : inbox.data) {
        if (row.unread > 0 && row.last_message_at && row.last_from_client && !out.some((o) => o.clientId === row.client_id)) {
          out.push({ clientId: row.client_id, reason: `Sent a message ${whenWord(diffDays(dayOf(row.last_message_at), today))}`, rank: 0 });
        }
      }
      return out.sort((a, b) => b.rank - a.rank).slice(0, MAX_NEEDS).map(({ clientId, reason }) => ({ clientId, reason }));
    },
    async week(clientId): Promise<SovaWeek> {
      const since = new Date(Date.now() - 31 * 86_400_000).toISOString();
      const [{ data, error }, finished, recent] = await Promise.all([
        supabase.rpc('assistant_read_week', { p_workspace: workspaceId, p_client: clientId, p_from: addDays(today, -6), p_to: today }, { get: true }),
        supabase.rpc('assistant_read_finished', { p_workspace: workspaceId, p_since: since }, { get: true }),
        supabase.rpc('assistant_read_messages', { p_workspace: workspaceId, p_client: clientId, p_limit: MESSAGES_READ }, { get: true }),
      ]);
      if (error) throw new Error('week');
      const workouts = data.map((w) => {
        const status: 'done' | 'missed' | 'planned' = w.done ? 'done' : w.scheduled_on < today ? 'missed' : 'planned';
        return { on: w.scheduled_on, name: w.name, status };
      });
      const week: SovaWeek = { planned: workouts.length, done: workouts.filter((w) => w.status === 'done').length, missed: workouts.filter((w) => w.status === 'missed').length, workouts };
      // The two extra numbers are tiles: without them the week still answers.
      if (!finished.error) {
        const last = finished.data.filter((l) => l.client_id === clientId).map((l) => l.finished_at).sort().at(-1);
        week.lastTrained = last ? diffDays(dayOf(last), today) : null;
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
