import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, diffDays, type Database, type IsoDate } from '@caltracker/shared';
import type { SovaClient, SovaMessage, SovaReads, SovaWeek } from './tools';

// Sova's reads in the browser, with the coach's own token (RLS and the two-step rule apply), every query scoped to the
// workspace the proxy's status named. Only names, dates, counts and message text: never photos, documents, phone
// numbers or emails (G8).

type Db = SupabaseClient<Database>;

const NO_WORKOUT_DAYS = 5;
const MAX_NEEDS = 5;
const MESSAGES_READ = 20;

const dayOf = (instant: string): IsoDate => instant.slice(0, 10);
const whenWord = (days: number) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

export function supabaseReads(supabase: Db, workspaceId: string, me: string, today: IsoDate): SovaReads {
  let clientsP: Promise<SovaClient[]> | null = null;
  const clients = () =>
    (clientsP ??= (async () => {
      const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
      if (members.error) throw new Error('clients');
      const ids = members.data.map((m) => m.user_id);
      if (ids.length === 0) return [];
      const names = await supabase.from('profiles').select('id, first_name, last_name').in('id', ids);
      if (names.error) throw new Error('names');
      return names.data
        .map((p) => ({ id: p.id, name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Client' }))
        .sort((a, b) => a.name.localeCompare(b.name));
    })());

  return {
    clients,
    async needs() {
      const since = new Date(Date.now() - 31 * 86_400_000).toISOString();
      const [list, joined, logs, inbox] = await Promise.all([
        clients(),
        supabase.from('workspace_members').select('user_id, created_at').eq('workspace_id', workspaceId).eq('role', 'client'),
        supabase.from('workout_logs').select('client_id, finished_at').eq('workspace_id', workspaceId).eq('status', 'completed').gte('finished_at', since).order('finished_at', { ascending: false }).limit(1000),
        // A read-only function (the Messages inbox's): unread counts per client. Its message text is not used.
        supabase.rpc('coach_inbox', { p_workspace: workspaceId }, { get: true }).select('client_id, last_message_at, last_sender_id, unread'),
      ]);
      if (joined.error || logs.error) throw new Error('needs');
      const unread = inbox.error ? [] : (inbox.data as { client_id: string; last_message_at: string | null; last_sender_id: string | null; unread: number | null }[]);
      const last = new Map<string, string>();
      for (const l of logs.data) if (l.finished_at && !last.has(l.client_id)) last.set(l.client_id, l.finished_at);
      const joinedOn = new Map(joined.data.map((m) => [m.user_id, m.created_at]));
      const out: { clientId: string; reason: string; rank: number }[] = [];
      for (const c of list) {
        const at = last.get(c.id);
        const since = at ? diffDays(dayOf(at), today) : null;
        const joinedDays = joinedOn.get(c.id) ? diffDays(dayOf(joinedOn.get(c.id)!), today) : 0;
        if (since === null && joinedDays >= NO_WORKOUT_DAYS) out.push({ clientId: c.id, reason: 'No workout for 30+ days', rank: 1000 });
        else if (since !== null && since >= NO_WORKOUT_DAYS) out.push({ clientId: c.id, reason: `No workout for ${since} days`, rank: since });
      }
      for (const row of unread) {
        if ((row.unread ?? 0) > 0 && row.last_message_at && row.last_sender_id !== me && !out.some((o) => o.clientId === row.client_id)) {
          out.push({ clientId: row.client_id, reason: `Sent a message ${whenWord(diffDays(dayOf(row.last_message_at), today))}`, rank: 0 });
        }
      }
      return out.sort((a, b) => b.rank - a.rank).slice(0, MAX_NEEDS).map(({ clientId, reason }) => ({ clientId, reason }));
    },
    async week(clientId): Promise<SovaWeek> {
      const { data, error } = await supabase
        .from('workouts')
        .select('name, scheduled_on, workout_logs(status)')
        .eq('workspace_id', workspaceId)
        .eq('client_id', clientId)
        .gte('scheduled_on', addDays(today, -6))
        .lte('scheduled_on', today)
        .order('scheduled_on');
      if (error) throw new Error('week');
      const workouts = data.flatMap((w) => {
        if (!w.scheduled_on) return [];
        const done = (w.workout_logs ?? []).some((l) => l.status === 'completed');
        const status: 'done' | 'missed' | 'planned' = done ? 'done' : w.scheduled_on < today ? 'missed' : 'planned';
        return [{ on: w.scheduled_on, name: w.name, status }];
      });
      return { planned: workouts.length, done: workouts.filter((w) => w.status === 'done').length, missed: workouts.filter((w) => w.status === 'missed').length, workouts };
    },
    async messages(clientId): Promise<SovaMessage[]> {
      const conv = await supabase.from('conversations').select('id').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle();
      if (conv.error) throw new Error('conversation');
      if (!conv.data) return [];
      const { data, error } = await supabase
        .from('messages')
        .select('sender_id, body, created_at')
        .eq('conversation_id', conv.data.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(MESSAGES_READ);
      if (error) throw new Error('messages');
      // Text only: photos are never read.
      return data
        .reverse()
        .filter((m) => m.body.trim() !== '')
        .map((m) => ({ from: m.sender_id === clientId ? 'client' : 'coach', at: m.created_at, text: m.body }));
    },
  };
}
