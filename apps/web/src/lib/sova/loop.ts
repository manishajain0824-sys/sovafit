import { ASSISTANT_LIMITS, assistantTool, offClientNamed, type AssistantBlock, type AssistantReply, type AssistantTurn, type SendMessageToolArgs } from '@caltracker/shared';
import type { SovaQuota } from './limits';
import { offView, runReadTool, type SovaClient, type SovaReads, type SovaView, type ToolScope } from './tools';

// Sova's loop runs in the coach's browser (plan 3.1 D): it sends the conversation to the proxy, runs read tools here
// with the coach's own sign-in, and stops a `send_message` call at a card. This module never imports an action, a
// write or the card's send (lib/sova/send.ts): the only way to send is the coach's click on the Confirm button
// (components/sova/confirm-card.tsx). sova-imports.test.ts checks that.

/** `quota`: the coach's uses left, as the proxy counted them with this call. */
export type ProxyAnswer = { ok: true; reply: AssistantReply; quota?: SovaQuota } | { ok: false; code: string; quota?: SovaQuota };
/** `clients`: every client this chat has read, for the proxy's check that none of them switched the assistant off. */
export type ProxyCall = (body: { today: string; clients: string[]; messages: AssistantTurn[] }) => Promise<ProxyAnswer>;

/** The conversation so far, and which clients' data it holds (every read is tagged). */
export type SovaThread = { turns: AssistantTurn[]; clients: string[]; clientText: boolean };
export const emptyThread = (): SovaThread => ({ turns: [], clients: [], clientText: false });

/** What the card shows and sends: built from checked arguments, the recipient fixed to one id. */
export type SovaCardSpec = { clientId: string; clientName: string; body: string; tainted: boolean };

export type SovaAnswer = {
  texts: string[];
  views: SovaView[];
  /** Client ids whose data this answer read ("What Sova read"). */
  read: string[];
  card: SovaCardSpec | null;
  error: string | null;
};

const DAILY = 'Sova has no uses left today. Try again tomorrow.';
const ERRORS: Record<string, string> = {
  rate_limited: 'That’s a lot of uses in a minute. Wait a moment, then ask again.',
  // Shown only when the proxy did not say when the limit resets (lib/sova/limits.ts has the full words).
  daily_limit: DAILY,
  coach_daily_limit: DAILY,
  workspace_daily_limit: DAILY,
  global_daily_limit: DAILY,
  monthly_limit: 'Sova has no uses left this month. Try again next month.',
  call_cap: 'That took too many steps. Try a simpler question.',
  too_large: 'This chat is too long. Start a new chat with the + button.',
  spend_cap: 'This chat is too long. Start a new chat with the + button.',
  sign_in: 'Sign in again to use Sova.',
  assistant_off: 'Sova is switched off.',
  not_coach: 'Sova is switched off.',
};
const errorText = (code: string) => ERRORS[code] ?? 'Sova can’t answer right now. Try again in a minute.';

const CARD_DRAWN = 'A card is shown to the coach to check; nothing is sent until the coach presses Confirm.';

type ProposedSend = SendMessageToolArgs;

type RunResult = {
  turns: AssistantTurn[];
  texts: string[];
  views: SovaView[];
  read: Set<string>;
  clientText: boolean;
  /** The first valid send_message call, with whether the context held client-written text then. */
  proposal: { args: ProposedSend; contextClients: Set<string>; clientText: boolean } | null;
  error: string | null;
  /** The proxy's code behind `error`. */
  code?: string;
  /** The latest count the proxy gave. */
  quota?: SovaQuota;
};

const uniq = (xs: Iterable<string>) => [...new Set(xs)];

/**
 * Runs model calls until the model stops asking for tools, or the per-question cap. Read tools run here; a send_message
 * call never runs: its checked arguments come back as a proposal, and the model is told a card was drawn.
 */
async function run(turns: AssistantTurn[], ctx: { today: string; proxy: ProxyCall; reads: SovaReads; scope: ToolScope; known: Set<string>; clientText: boolean }): Promise<RunResult> {
  const out: RunResult = { turns: [...turns], texts: [], views: [], read: new Set(), clientText: ctx.clientText, proposal: null, error: null };
  const contextClients = new Set(ctx.known);
  for (let call = 0; call < ASSISTANT_LIMITS.maxCallsPerQuestion; call++) {
    const answer = await ctx.proxy({ today: ctx.today, clients: [...contextClients], messages: out.turns });
    if (answer.quota) out.quota = answer.quota;
    // A limit with its reset time is said by the panel, in full, instead of an error.
    if (!answer.ok) return { ...out, error: answer.quota?.reached ? null : errorText(answer.code), code: answer.code };
    const content: AssistantBlock[] = answer.reply.content;
    if (content.length === 0) return { ...out, error: errorText('empty') };
    out.turns.push({ role: 'assistant', content });
    for (const b of content) if (b.type === 'text') out.texts.push(b.text);
    const calls = content.filter((b): b is Extract<AssistantBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (calls.length === 0) return out;
    const results = [];
    for (const c of calls) {
      const tool = assistantTool(c.name);
      if (tool?.kind === 'confirm') {
        const parsed = tool.args.safeParse(c.input);
        const okFor = parsed.success && (!ctx.scope.onlyClient || (parsed.data as ProposedSend).client_id === ctx.scope.onlyClient);
        if (!okFor || out.proposal) {
          results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify({ error: out.proposal ? 'one_card_at_a_time' : 'bad_arguments' }), is_error: true });
          continue;
        }
        out.proposal = { args: parsed.data as ProposedSend, contextClients: new Set(contextClients), clientText: out.clientText };
        results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify({ result: CARD_DRAWN }) });
        continue;
      }
      const r = await runReadTool(c.name, c.input, ctx.reads, ctx.scope);
      for (const id of r.clientIds) {
        out.read.add(id);
        contextClients.add(id);
      }
      if (r.clientText) out.clientText = true;
      if (r.view) out.views.push(r.view);
      results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
    }
    out.turns.push({ role: 'user', content: results });
  }
  // Still asking for tools after the cap: this question's turns are dropped (the thread must end on an answer).
  return { ...out, error: errorText('call_cap') };
}

/** Finished questions sent again with a new one. */
const KEEP_QUESTIONS = 6;

/**
 * The chat so far, as sent with a new question. The last question stays whole, with what it read, so "and her
 * messages?" or "make it shorter" still work. Of older ones only the coach's words and Sova's answer stay: what they
 * read is old, and can be read again. Thinking is dropped from all of them: the provider refuses a thinking block whose
 * earlier turns changed, and only the question in progress needs its own. Done once per question, never during one.
 */
function shortened(turns: AssistantTurn[]): AssistantTurn[] {
  const questions: AssistantTurn[][] = [];
  for (const t of turns) {
    if (t.role === 'user' && typeof t.content === 'string') questions.push([t]);
    else questions.at(-1)?.push(t);
  }
  const kept = questions.slice(-KEEP_QUESTIONS);
  return kept.flatMap((q, i) => {
    if (i === kept.length - 1) {
      const whole = q.map((t) => (t.role === 'assistant' ? { ...t, content: t.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking') } : t));
      if (whole.every((t) => t.content.length > 0)) return whole;
    }
    const said = q.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n').slice(0, ASSISTANT_LIMITS.maxTextChars);
    return said.trim() ? [q[0]!, { role: 'assistant' as const, content: [{ type: 'text' as const, text: said }] }] : [];
  });
}

export async function askSova(input: { thread: SovaThread; question: string; today: string; proxy: ProxyCall; reads: SovaReads }): Promise<{ thread: SovaThread; answer: SovaAnswer; quota?: SovaQuota | undefined }> {
  const { question, today, proxy, reads } = input;
  // Clients may switch the assistant off at any time, so this is asked afresh for every question, before anything is
  // sent. A question that names one of them is answered here, without the model; a chat that already read one of them
  // starts again from nothing. Not knowing who is off means not asking.
  let off: SovaClient[];
  let readable: SovaClient[];
  try {
    [off, readable] = await Promise.all([reads.off(), reads.clients()]);
  } catch {
    return { thread: input.thread, answer: { texts: [], views: [], read: [], card: null, error: errorText('unavailable') } };
  }
  const thread = input.thread.clients.some((id) => off.some((c) => c.id === id)) ? emptyThread() : input.thread;
  const named = offClientNamed(question, off, readable);
  if (named) return { thread, answer: { texts: [], views: [offView(named)], read: [], card: null, error: null } };
  const start: AssistantTurn[] = [...shortened(thread.turns), { role: 'user', content: question }];
  const main = await run(start, { today, proxy, reads, scope: {}, known: new Set(thread.clients), clientText: thread.clientText });
  const answer: SovaAnswer = { texts: main.texts, views: main.views, read: uniq(main.read), card: null, error: main.error };
  // Someone in this chat switched it off while it was open: the chat is dropped, so the next question starts clean.
  if (main.code === 'client_off') return { thread: emptyThread(), answer: { ...answer, texts: [], views: [], read: [] }, quota: main.quota };
  // Refused or failed part way: the thread stays as it was.
  if (main.code || main.error) return { thread, answer, quota: main.quota };

  let quota = main.quota;
  const p = main.proposal;
  if (p) {
    const names = new Map((await reads.clients().catch(() => [])).map((c) => [c.id, c.name]));
    const name = names.get(p.args.client_id);
    const others = [...p.contextClients].some((id) => id !== p.args.client_id);
    if (!name) {
      // Not a current client of this workspace: no card.
    } else if (!others) {
      answer.card = { clientId: p.args.client_id, clientName: name, body: p.args.body, tainted: p.clientText };
    } else {
      // The context held other clients' data: write the draft again in a fresh context that sees only this client's
      // data and the coach's own words (plan 3.7, G18). Its texts are not shown; only its card is.
      const redraft = await run([{ role: 'user', content: question }], { today, proxy, reads, scope: { onlyClient: p.args.client_id }, known: new Set(), clientText: false });
      quota = redraft.quota ?? quota;
      const q = redraft.proposal;
      if (!redraft.code && !redraft.error && q && q.args.client_id === p.args.client_id) {
        answer.card = { clientId: q.args.client_id, clientName: name, body: q.args.body, tainted: q.clientText };
        for (const id of redraft.read) if (!answer.read.includes(id)) answer.read.push(id);
      }
    }
    if (!answer.card) answer.texts = [...answer.texts.filter((t) => t.trim()), 'I couldn’t prepare that card. Try asking again.'];
  }
  return {
    thread: { turns: main.turns, clients: uniq([...thread.clients, ...main.read]), clientText: thread.clientText || main.clientText },
    answer,
    quota,
  };
}
