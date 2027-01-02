import { assistantTool, stripInvisible } from '@caltracker/shared';
import { howToSteps } from './how-to';
import { clientLink, messagesLink, pageLink } from './routes';

// Sova's read tools, run in the coach's browser with the coach's own sign-in (plan 3.1 D.2): row-level security and the
// database's two-step rule are the guard, and every read is scoped to the workspace the proxy's status named. Results
// go to the model as JSON; text a client wrote sits in `client_text` fields (data, never instructions; plan 3.7), and
// every result is tagged with the client ids it holds, so a draft for one client can be kept from the others (G18).
// No photos, documents, phone numbers or emails are ever read (G8).

export type SovaClient = { id: string; name: string };
export type SovaWeek = {
  planned: number;
  done: number;
  missed: number;
  workouts: { on: string; name: string; status: 'done' | 'missed' | 'planned' }[];
  /** For the coach's tiles only, never sent to the model: days since the last finished workout (null: none in 30 days). */
  lastTrained?: number | null;
  /** For the coach's tiles only: messages with this client in the last 7 days. */
  messages?: number;
};
export type SovaMessage = { from: 'client' | 'coach'; at: string; text: string };

/** The data reads, already scoped to the coach's Sova workspace. */
export interface SovaReads {
  /** Current clients Sova may read. */
  clients(): Promise<SovaClient[]>;
  /** Current clients who switched the assistant off: for saying so to the coach, never for the model. */
  off(): Promise<SovaClient[]>;
  needs(): Promise<{ clientId: string; reason: string }[]>;
  week(clientId: string): Promise<SovaWeek>;
  messages(clientId: string): Promise<SovaMessage[]>;
}

export type SovaView =
  | { kind: 'clients'; rows: { clientId: string; name: string; line: string; href: string }[] }
  | { kind: 'link'; href: string; title: string; sub: string; person?: boolean }
  /** One client's week: number tiles, then the row that opens the client. */
  | { kind: 'week'; clientId: string; name: string; href: string; tiles: { label: string; value: string }[]; stats?: { done: number; planned: number; lastTrained: number | null } }
  /** "What can you do?": the grouped chips. */
  | { kind: 'can' }
  /** This client switched the assistant off: our words and a link to Messages, nothing read. */
  | { kind: 'off'; clientId: string; firstName: string; href: string | null };

export type ToolOutcome = { content: string; isError: boolean; clientIds: string[]; clientText: boolean; view: SovaView | null; /** Messages sent to the model by this read. */ messages?: number };

/** `onlyClient`: a draft for this client: nothing about anyone else is read. */
export type ToolScope = { onlyClient?: string; /** The coach asked who is waiting for a reply: who stopped training is not an answer. */ waiting?: boolean };

/** Between the reasons in one "who needs me" line (reads.ts). */
export const REASONS = ' · ';
/** The part of a reason about messages: "Sent a message yesterday", "2 unread messages". */
const aboutMessages = (reason: string): string =>
  reason
    .split(REASONS)
    .filter((r) => /\bmessages?\b/.test(r))
    .join(REASONS);
const ONLY_UNREAD = 'Only clients with unread messages. Messages read but not answered are not checked: say so if nobody is listed.';

const refuse = (why: string): ToolOutcome => ({ content: JSON.stringify({ error: why }), isError: true, clientIds: [], clientText: false, view: null });
const result = (data: unknown, clientIds: string[], extra: Partial<ToolOutcome> = {}): ToolOutcome => ({
  content: stripInvisible(JSON.stringify(data)),
  isError: false,
  clientIds,
  clientText: false,
  view: null,
  ...extra,
});
const firstName = (name: string) => name.split(' ')[0] || name;
/** What the coach sees for a client who switched the assistant off. */
export const offView = (c: SovaClient): SovaView => ({ kind: 'off', clientId: c.id, firstName: stripInvisible(firstName(c.name)), href: messagesLink(c.id) });
const clean = (s: string) => stripInvisible(s);
/** A client types their own name, so the model gets it as client text too (plan 3.7). It does not raise the card's warning,
 *  which speaks of messages. */
export const nameForModel = (name: string) => ({ client_text: clean(name) });

/** A message read asks for at most this many (reads.ts), so a full page means "this many or more". */
export const MESSAGES_READ = 20;

const daysWord = (days: number | null) => (days === null ? '30+ days' : days <= 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`);

/** Message text sent per read. A longer message is cut and says so; the newest messages win when they don't all fit. */
const MESSAGE_CHARS = 1500;
const MESSAGES_CHARS = 9000;
/** The "who needs me" rows sent per read. */
const NEEDS_CHARS = 9000;

/** Messages for the model, oldest first as read. The field name says who wrote it; times are to the minute, in UTC. */
function messageRows(msgs: SovaMessage[]) {
  const messages: Record<string, string>[] = [];
  let room = MESSAGES_CHARS;
  for (const m of [...msgs].reverse()) {
    const text = clean(m.text);
    const row = {
      at: `${new Date(m.at).toISOString().slice(0, 16)}Z`,
      [m.from === 'client' ? 'client_text' : 'coach_text']: text.length > MESSAGE_CHARS ? `${text.slice(0, MESSAGE_CHARS)}… (cut)` : text,
    };
    room -= JSON.stringify(row).length;
    if (room < 0) break;
    messages.unshift(row);
  }
  return { messages, older: msgs.length - messages.length };
}

export async function runReadTool(name: string, input: unknown, reads: SovaReads, scope: ToolScope): Promise<ToolOutcome> {
  const tool = assistantTool(name);
  if (!tool || tool.kind !== 'read') return refuse('unknown_tool');
  const parsed = tool.args.safeParse(input);
  if (!parsed.success) return refuse('bad_arguments');
  const args = parsed.data as { client_id?: string; status?: string; topic?: string };
  if (args.client_id && scope.onlyClient && args.client_id !== scope.onlyClient) return refuse('only_this_client');
  try {
    if (args.client_id) {
      const off = (await reads.off()).find((c) => c.id === args.client_id);
      if (off) return { ...refuse('client_off'), view: offView(off) };
    }
    switch (name) {
      case 'list_clients': {
        // Current clients only; there is no paused list yet.
        if (args.status === 'paused') return result({ clients: [] }, []);
        const all = (await reads.clients()).filter((c) => !scope.onlyClient || c.id === scope.onlyClient);
        return result({ clients: all.map((c) => ({ id: c.id, client_name: nameForModel(c.name) })) }, all.map((c) => c.id));
      }
      case 'who_needs_me_today': {
        if (scope.onlyClient) return refuse('only_this_client');
        const [needs, clients] = await Promise.all([reads.needs(), reads.clients()]);
        const names = new Map(clients.map((c) => [c.id, clean(c.name)]));
        const rows = needs.flatMap((n) => {
          const href = clientLink(n.clientId);
          const nm = names.get(n.clientId);
          const line = scope.waiting ? aboutMessages(n.reason) : n.reason;
          return href && nm && line ? [{ clientId: n.clientId, name: nm, line, href }] : [];
        });
        // The coach sees every row; the model gets the true count, and as many rows as the proxy takes.
        const listed: { id: string; client_name: { client_text: string }; reason: string }[] = [];
        let room = NEEDS_CHARS;
        for (const r of rows) {
          const row = { id: r.clientId, client_name: nameForModel(r.name), reason: r.line };
          room -= JSON.stringify(row).length + 1;
          if (room < 0) break;
          listed.push(row);
        }
        return result(
          { total: rows.length, clients: listed, ...(listed.length < rows.length ? { more_not_listed: rows.length - listed.length } : {}), ...(scope.waiting ? { note: ONLY_UNREAD } : {}) },
          rows.map((r) => r.clientId),
          { view: rows.length ? { kind: 'clients', rows } : null },
        );
      }
      case 'get_client_week': {
        const id = args.client_id!;
        const [{ lastTrained, messages, ...week }, clients] = await Promise.all([reads.week(id), reads.clients()]);
        const nm = clients.find((c) => c.id === id)?.name;
        const href = clientLink(id);
        const tiles = [
          ...(week.planned ? [{ label: 'Workouts', value: `${week.done} / ${week.planned}` }] : []),
          ...(lastTrained === undefined ? [] : [{ label: 'Last trained', value: daysWord(lastTrained) }]),
          ...(messages === undefined ? [] : [{ label: 'Messages', value: messages >= MESSAGES_READ ? `${MESSAGES_READ}+` : String(messages) }]),
        ];
        return result({ client_id: id, week, ...(week.missed ? { note: 'Missed means planned and not done. Say missed, never not logged.' } : {}) }, [id], { view: href && nm ? { kind: 'week', clientId: id, name: clean(nm), href, tiles, stats: { done: week.done, planned: week.planned, lastTrained: lastTrained ?? null } } : null });
      }
      case 'get_client_messages': {
        const id = args.client_id!;
        const [msgs, clients] = await Promise.all([reads.messages(id), reads.clients()]);
        const nm = clients.find((c) => c.id === id)?.name;
        const href = messagesLink(id);
        const { messages, older } = messageRows(msgs);
        return result({ client_id: id, messages, ...(older ? { older_not_shown: older } : {}) }, [id], {
          clientText: msgs.some((m) => m.from === 'client'),
          messages: messages.length,
          view: href && nm ? { kind: 'link', href, title: clean(nm), sub: 'Open messages', person: true } : null,
        });
      }
      case 'find_page': {
        const topic = args.topic ?? '';
        const link = pageLink(topic);
        if (!link) return refuse('unknown_topic');
        const steps = howToSteps(topic);
        // The link is drawn for the coach; the model gets the page's name only, so it has no address to repeat.
        return result({ page: link.label.replace(/^Open /, ''), note: `A link to it is shown to the coach.${steps ? ' Words before this call are not shown: give the whole answer now.' : ''}`, ...(steps && { help_steps: steps }) }, [], { view: { kind: 'link', href: link.href, title: link.label.replace(/^Open /, ''), sub: 'Open the page' } });
      }
      case 'what_i_can_do':
        return result({ note: 'The list of things you can do is shown under your answer: add one short line only.' }, [], { view: { kind: 'can' } });
      default:
        return refuse('unknown_tool');
    }
  } catch {
    return refuse('read_failed');
  }
}
