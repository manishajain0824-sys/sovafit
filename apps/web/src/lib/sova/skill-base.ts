import { clientsNamed, normalizeSearchText, offClientNamed, skillOf, stripInvisible, type AssistantSkill, type AssistantTurn, type IsoDate } from '@caltracker/shared';
import { offView, type SovaClient, type SovaView } from './tools';

// What Sova's skills share (workout.ts, meal.ts): who a draft may be for, what may be written about, and the answers a
// tool call gets back. The rules live here once, so a new skill cannot forget one.

export type SkillResult = { content: string; isError: boolean; clientIds: string[] };
export type SovaSkill<Step> = {
  run(name: string, input: unknown): Promise<SkillResult>;
  /** Set once the question is answered. */
  step: Step | null;
  view: SovaView | null;
};
export type SkillContext = {
  today: IsoDate;
  readable: SovaClient[];
  off: SovaClient[];
  /** What the coach typed in this chat. */
  words: string;
  /** Only these clients may be named or assigned. */
  only?: string[];
};
export type PersonRow = { client: SovaClient; line: string };

export const firstName = (name: string) => name.split(' ')[0] || name;

/** "Last trained Monday", for the rows that tell two clients apart. */
export function lastTrainedLine(days: number | undefined, today: IsoDate): string {
  if (days === undefined) return 'No workout for 30+ days';
  if (days <= 0) return 'Last trained today';
  if (days === 1) return 'Last trained yesterday';
  if (days > 6) return `Last trained ${days} days ago`;
  const weekday = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  return `Last trained ${weekday}`;
}

export async function peopleRows(clients: readonly SovaClient[], reads: { lastTrained(): Promise<Map<string, number>> }, today: IsoDate): Promise<PersonRow[]> {
  const last = await reads.lastTrained().catch(() => null);
  return clients.map((client) => ({ client, line: last ? lastTrainedLine(last.get(client.id), today) : 'Client' }));
}

const OPEN = 'sova_open_';
const OLD_DRAFT = JSON.stringify({ note: 'An older draft. The current one is below.' });

/**
 * The turns that open a skill's tools without asking the model first. They count as one of the question's model calls
 * at the proxy. `result` holds the draft as it is now: the coach may have changed it by hand.
 */
export function openedTurns(before: AssistantTurn[], tool: string, result: string): AssistantTurn[] {
  // One more than any still in the chat: the provider refuses a repeated id, and old turns are dropped as the chat grows.
  const used = before.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' && b.id.startsWith(OPEN) ? [Number(b.id.slice(OPEN.length))] : [])) : []));
  const id = `${OPEN}${Math.max(0, ...used) + 1}`;
  return [
    { role: 'assistant', content: [{ type: 'tool_use', id, name: tool, input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result }] },
  ];
}

/** The skill behind the question Sova ended on: what the coach types next is the answer. Null when it asked nothing. */
export function askedSkill(turns: readonly AssistantTurn[]): AssistantSkill | null {
  const calls = (ts: readonly AssistantTurn[]) => ts.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' ? [b.name] : [])) : []));
  const last = turns.slice(turns.map((t) => t.role === 'user' && typeof t.content === 'string').lastIndexOf(true) + 1);
  return calls(last).includes('ask_coach') ? (calls(turns).flatMap((n) => skillOf(n) ?? []).at(-1) ?? 'workout') : null;
}

/** Only the newest draft is worth sending again. */
export const withoutOldDrafts = (turns: AssistantTurn[]): AssistantTurn[] =>
  turns.map((t) =>
    t.role === 'user' && typeof t.content !== 'string' && t.content.some((r) => r.tool_use_id.startsWith(OPEN))
      ? { ...t, content: t.content.map((r) => (r.tool_use_id.startsWith(OPEN) ? { ...r, content: OLD_DRAFT } : r)) }
      : t,
  );

/** What the coach typed in this chat, newest kept, for a draft written again without other clients' data. */
export function coachWords(turns: readonly AssistantTurn[], max: number): string {
  return turns
    .flatMap((t) => (t.role === 'user' && typeof t.content === 'string' ? [t.content] : []))
    .join('\n')
    .slice(-max);
}

export const ok = (data: unknown, clientIds: string[] = []): SkillResult => ({ content: stripInvisible(JSON.stringify(data)), isError: false, clientIds });
export const fix = (problems: string[], more: Record<string, unknown> = {}): SkillResult => ({ content: stripInvisible(JSON.stringify({ error: 'fix_these', problems, ...more })), isError: true, clientIds: [] });

export function skillPeople(ctx: SkillContext) {
  const clients = ctx.only ? ctx.readable.filter((c) => ctx.only!.includes(c.id)) : ctx.readable;
  const said = ` ${normalizeSearchText(ctx.words)} `;
  const coachSaid = (name: string) => {
    const n = normalizeSearchText(name);
    return n !== '' && (said.includes(` ${n}`) || said.includes(` ${n.replace(/s$/, '')}`));
  };
  return {
    /** The clients a draft may be for. */
    clients,
    coachSaid,

    /** The clients a name may mean. The coach may have written the full name where the model passed on only the first. */
    named(typed: string): SovaClient[] {
      const hits = clientsNamed(typed, clients);
      const exact = hits.length > 1 ? hits.filter((c) => said.includes(` ${normalizeSearchText(c.name)} `)) : [];
      return exact.length === 1 ? exact : hits;
    },
    offNamed: (typed: string): SovaClient | undefined => clientsNamed(typed, ctx.off)[0],

    /** The clients behind the ids, the one who switched Sova off, or the problem. */
    byId(ids: readonly string[]): { clients: SovaClient[] } | { off: SovaClient } | { problem: string } {
      const out: SovaClient[] = [];
      for (const id of ids) {
        const off = ctx.off.find((c) => c.id === id);
        if (off) return { off };
        const c = clients.find((x) => x.id === id);
        if (!c) return { problem: `client_ids: ${id} is not one of the coach's clients. Use the id from find_client.` };
        out.push(c);
      }
      return { clients: out };
    },

    /** Words about someone else never reach a client: another client's name only if the coach wrote it. */
    namesSomeoneElse(texts: readonly string[], before: readonly string[], to: readonly SovaClient[], what: string): string | null {
      const others = [...ctx.off, ...ctx.readable].filter((c) => !to.some((t) => t.id === c.id));
      for (const text of texts.filter((t) => !before.includes(t))) {
        const who = offClientNamed(text, others, to);
        if (who && !coachSaid(firstName(who.name))) return `The name and notes must not mention another client. Write only about the clients this ${what} is for.`;
      }
      return null;
    },
  };
}

/** A call about a client who switched the assistant off. */
export function offResult(skill: { view: SovaView | null }, c: SovaClient): SkillResult {
  skill.view = offView(c);
  return { content: JSON.stringify({ error: 'client_off' }), isError: true, clientIds: [] };
}
