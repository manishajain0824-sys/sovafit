import { localAnswer, localAnswerWords as W, stripInvisible, type AssistantTurn, type LocalIntent, type LocalIntentKind, type LocalStep } from '@caltracker/shared';
import { emptyThread, type SovaAnswer, type SovaThread } from './loop';
import { clientLink } from './routes';
import { runReadTool, type SovaClient, type SovaReads, type SovaView } from './tools';
import { askedSkill } from './skill-base';

// Ready answers (drawing free-v1; plan sova-cost.md 1b-1e): questions answered by our own code, with no AI call. The
// strict matcher lives in packages/shared (localAnswer). Nothing here can reach the proxy: it is never passed in. The
// same checks as an AI question come first (who turned off AI is asked afresh; a chat holding one of them starts
// again), and client data goes through the same read tools (runReadTool refuses a client who turned off AI).

/** A client to pick: the id checked here is what the tap sends back, never the name. */
export type SovaPick = { clientId: string; name: string; line: string };

export type SovaReady = {
  kind: LocalIntentKind;
  /** The coach's question, for "Ask Sova instead" and a shared thumbs-down. */
  question: string;
  line: string | null;
  steps?: readonly LocalStep[];
  picks?: SovaPick[];
  /** "Search clients" opens this page. */
  search?: string;
  /** "What Sova read: …" */
  readLabel?: string;
  /** Thumbs and "Ask Sova instead" are shown (not on a question back, or on a client who turned off AI). */
  rate: boolean;
};

/** How many clients "Which client?" offers before "Search clients". */
const PICKS = 4;

const byName = (a: SovaClient, b: SovaClient) => a.name.localeCompare(b.name);

/** A made-up tool call and its result, so a follow-up question has the context (plan 1e). */
function withRead(thread: SovaThread, question: string, name: string, input: Record<string, string>, content: string, line: string, ids: string[]): SovaThread {
  const id = `sova_ready_${crypto.randomUUID().replace(/-/g, '')}`;
  const turns: AssistantTurn[] = [
    ...thread.turns,
    { role: 'user', content: question },
    { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
    { role: 'assistant', content: [{ type: 'text', text: line }] },
  ];
  const uniq = (xs: string[]) => [...new Set(xs)];
  return { ...thread, turns, clients: uniq([...thread.clients, ...ids]), details: uniq([...(thread.details ?? []), ...ids]), data: uniq([...(thread.data ?? thread.clients), ...ids]) };
}

const answer = (ready: SovaReady, views: SovaView[] = [], read: string[] = [], notIncluded = 0): SovaAnswer => ({
  texts: [],
  views,
  read,
  card: null,
  error: null,
  ready,
  ...(notIncluded ? { notIncluded } : {}),
});

async function picks(clients: readonly SovaClient[], reads: SovaReads): Promise<SovaPick[]> {
  return Promise.all(
    clients.map(async (c) => {
      const r = await runReadTool('get_client_week', { client_id: c.id }, reads, {});
      const days = r.view?.kind === 'week' ? r.view.stats?.lastTrained ?? null : null;
      return { clientId: c.id, name: stripInvisible(c.name), line: W.lastTrained(days) };
    }),
  );
}

/**
 * A ready answer, or null to ask the AI as before. `pick`: a client id the coach tapped in "Which one?" or "Which
 * client?", answered with that client's week when they are still readable.
 */
export async function readyAnswer(input: { thread: SovaThread; question: string; today: string; reads: SovaReads; pick?: string }): Promise<{ thread: SovaThread; answer: SovaAnswer } | null> {
  const { question, reads } = input;
  // What the coach types now answers Sova's own question about a workout: that is the AI's.
  if (!input.pick && askedSkill(input.thread.turns) !== null) return null;
  let off: SovaClient[];
  let readable: SovaClient[];
  try {
    [off, readable] = await Promise.all([reads.off(), reads.clients()]);
  } catch {
    return null;
  }
  const thread = input.thread.clients.some((id) => off.some((c) => c.id === id)) ? emptyThread() : input.thread;
  let intent: LocalIntent<SovaClient> | null;
  if (input.pick) {
    const picked = readable.find((c) => c.id === input.pick);
    const gone = off.find((c) => c.id === input.pick);
    intent = picked ? { kind: 'client_week', client: picked } : gone ? { kind: 'off', client: gone } : null;
  } else {
    intent = localAnswer(question, readable, off);
  }
  if (!intent) return null;
  const base = { kind: intent.kind, question };
  try {
    switch (intent.kind) {
      case 'who_needs_me': {
        const r = await runReadTool('who_needs_me_today', {}, reads, {});
        if (r.isError) return null;
        const rows = r.view?.kind === 'clients' ? r.view.rows.length : 0;
        const line = W.needs(rows);
        return {
          thread: withRead(thread, question, 'who_needs_me_today', {}, r.content, line, r.clientIds),
          answer: answer({ ...base, line, readLabel: W.read(W.readClients(rows)), rate: true }, r.view ? [r.view] : [], r.clientIds, off.length),
        };
      }
      case 'client_week': {
        const c = intent.client;
        const r = await runReadTool('get_client_week', { client_id: c.id }, reads, {});
        if (r.view?.kind === 'off') return { thread, answer: answer({ ...base, kind: 'off', line: W.off(stripInvisible(c.name)), rate: false }, offRow(c)) };
        if (r.isError || r.view?.kind !== 'week' || !r.view.stats) return null;
        const { done, planned, lastTrained } = r.view.stats;
        const name = r.view.name;
        const line = W.week(name, done, planned, lastTrained);
        const tiles = [...(planned ? [{ label: W.tiles.workouts, value: W.tiles.done(done, planned) }] : []), { label: W.tiles.lastTrained, value: W.tiles.days(lastTrained) }];
        const view: SovaView = { kind: 'week', clientId: c.id, name, href: r.view.href, tiles };
        return {
          thread: withRead(thread, question, 'get_client_week', { client_id: c.id }, r.content, line, r.clientIds),
          answer: answer({ ...base, line, readLabel: W.read(W.readWeek(name)), rate: true }, [view], r.clientIds),
        };
      }
      case 'off':
        return { thread, answer: answer({ ...base, line: W.off(stripInvisible(intent.client.name)), rate: false }, offRow(intent.client)) };
      case 'which': {
        const count = intent.clients.length + intent.notIncluded;
        return { thread, answer: answer({ ...base, line: W.which(stripInvisible(intent.name), count), picks: await picks([...intent.clients].sort(byName), reads), rate: false }, [], [], intent.notIncluded) };
      }
      case 'pick_client':
        return { thread, answer: answer({ ...base, line: W.pickClient, picks: await picks([...readable].sort(byName).slice(0, PICKS), reads), search: '/clients', rate: false }, [], [], off.length) };
      case 'where':
        return { thread, answer: answer({ ...base, line: intent.line, rate: true }, [{ kind: 'link', href: intent.route, title: intent.title, sub: intent.sub }]) };
      case 'how_to':
        return { thread, answer: answer({ ...base, line: null, steps: intent.steps, rate: true }, [{ kind: 'link', href: intent.route, title: intent.title, sub: intent.sub }]) };
      case 'can':
        return { thread, answer: answer({ ...base, line: null, rate: true }, [{ kind: 'can' }]) };
    }
  } catch {
    return null;
  }
}

/** The row under the off words: their client page, never their data. */
function offRow(c: SovaClient): SovaView[] {
  const href = clientLink(c.id);
  return href ? [{ kind: 'link', href, title: stripInvisible(c.name), sub: W.openPage }] : [];
}
