import { ASSISTANT_LIMITS, assistantTool, offClientNamed, wantsWorkout, type AssistantBlock, type AssistantReply, type AssistantTurn, type SendMessageToolArgs } from '@caltracker/shared';
import { UNAVAILABLE, type SovaQuota } from './limits';
import type { SovaReady } from './ready';
import { offView, runReadTool, type SovaClient, type SovaReads, type SovaView, type ToolScope } from './tools';
import { askedCoach, coachWords, openerTurns, withoutOldDrafts, workoutSkill, type WorkoutInput, type WorkoutSkill, type WorkoutStep } from './workout';

// Sova's loop runs in the coach's browser (plan 3.1 D): it sends the conversation to the proxy, runs read tools here
// with the coach's own sign-in, and stops a `send_message` call at a card. This module never imports an action, a
// write or the card's send (lib/sova/send.ts): the only way to send is the coach's click on the Confirm button
// (components/sova/confirm-card.tsx). sova-imports.test.ts checks that.

/** `quota`: the coach's uses left, as the proxy counted them with this call. */
export type ProxyAnswer = { ok: true; reply: AssistantReply; quota?: SovaQuota } | { ok: false; code: string; quota?: SovaQuota };
/**
 * `clients`: every client this chat has read, for the proxy's check that none of them switched the assistant off.
 * `question`: a random id, the same for every call of one question, to count them in the token log.
 */
export type ProxyCall = (body: { today: string; question: string; clients: string[]; messages: AssistantTurn[] }) => Promise<ProxyAnswer>;

/** The conversation so far, and which clients' data it holds (every read is tagged). */
export type SovaThread = {
  turns: AssistantTurn[];
  clients: string[];
  /** The clients whose workouts or messages it holds, not only their names. */
  details?: string[];
  clientText: boolean;
};
export const emptyThread = (): SovaThread => ({ turns: [], clients: [], clientText: false });

/** What the card shows and sends: built from checked arguments, the recipient fixed to one id. */
export type SovaCardSpec = { clientId: string; clientName: string; body: string; tainted: boolean };

export type SovaAnswer = {
  texts: string[];
  views: SovaView[];
  /** Client ids whose data this answer read ("What Sova read"). */
  read: string[];
  /** Client messages and replies this answer sent to the model. */
  messages?: number;
  card: SovaCardSpec | null;
  /** The workout skill's answer: a draft to check, or what it needs to know first. */
  workout?: WorkoutStep;
  error: string | null;
  /** A ready answer: drawn by our code, no AI used (lib/sova/ready.ts). */
  ready?: SovaReady;
  /** Clients left out of a client list because they turned off AI (a count only). */
  notIncluded?: number;
};

const DAILY = 'Sova has no uses left today. Try again tomorrow.';
const ERRORS: Record<string, string> = {
  rate_limited: 'That’s a lot of uses in a minute. Wait a moment, then ask again.',
  // Shown only when the proxy did not say when the limit resets (lib/sova/limits.ts has the full words).
  daily_limit: DAILY,
  coach_daily_limit: DAILY,
  workspace_daily_limit: DAILY,
  global_daily_limit: DAILY,
  assistant_paused: UNAVAILABLE,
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
  /** Of those, the clients whose workouts or messages were read. */
  details: Set<string>;
  /** Messages sent to the model. */
  messages: number;
  clientText: boolean;
  /** The first valid send_message call, with whether the context held client-written text then. */
  proposal: { args: ProposedSend; contextClients: Set<string>; clientText: boolean } | null;
  error: string | null;
  /** The proxy's code behind `error`. */
  code?: string;
  /** The latest count the proxy gave. */
  quota?: SovaQuota;
};

/** Reads of more than a client's name. */
const DETAIL_READS: readonly string[] = ['who_needs_me_today', 'get_client_week', 'get_client_messages'];
/** The thread must end on an answer: the card's words are ours, so the model is not asked for any. */
const CARD_ANSWER: AssistantTurn = { role: 'assistant', content: [{ type: 'text', text: 'Shown to the coach.' }] };
/** Tools whose view is the whole answer, so the model is not asked for a sentence about it. */
const VIEW_IS_ANSWER: readonly string[] = ['find_page', 'what_i_can_do'];
/** A scope that reads no client at all. */
const NOBODY = 'nobody';

const uniq = (xs: Iterable<string>) => [...new Set(xs)];

/**
 * Runs model calls until the model stops asking for tools, or the per-question cap. Read tools run here; a send_message
 * call never runs: its checked arguments come back as a proposal, and the question ends there, with the card.
 */
async function run(turns: AssistantTurn[], ctx: { today: string; id: string; proxy: ProxyCall; reads: SovaReads; scope: ToolScope; known: Set<string>; clientText: boolean; skill?: WorkoutSkill | null; calls?: number }): Promise<RunResult> {
  const out: RunResult = { turns: [...turns], texts: [], views: [], read: new Set(), details: new Set(), messages: 0, clientText: ctx.clientText, proposal: null, error: null };
  const contextClients = new Set(ctx.known);
  /** So far only a page link or the list of what Sova can do was asked for, and each was shown. */
  let onlyViews = !ctx.scope.onlyClient;
  for (let call = 0; call < (ctx.calls ?? ASSISTANT_LIMITS.maxCallsPerQuestion); call++) {
    const answer = await ctx.proxy({ today: ctx.today, question: ctx.id, clients: [...contextClients], messages: out.turns });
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
      if (!VIEW_IS_ANSWER.includes(c.name)) onlyViews = false;
      const tool = assistantTool(c.name);
      if (ctx.skill && (tool?.skill === 'workout' || c.name === 'open_workout_builder')) {
        const r = out.proposal ? { content: JSON.stringify({ error: 'one_card_at_a_time' }), isError: true, clientIds: [] } : await ctx.skill.run(c.name, c.input);
        for (const id of r.clientIds) {
          out.read.add(id);
          contextClients.add(id);
        }
        results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
        continue;
      }
      if (tool?.kind === 'confirm') {
        const parsed = tool.args.safeParse(c.input);
        const okFor = parsed.success && (!ctx.scope.onlyClient || (parsed.data as ProposedSend).client_id === ctx.scope.onlyClient);
        if (!okFor || out.proposal || ctx.skill?.step) {
          results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify({ error: out.proposal || ctx.skill?.step ? 'one_card_at_a_time' : 'bad_arguments' }), is_error: true });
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
        if (DETAIL_READS.includes(c.name)) out.details.add(id);
      }
      if (r.clientText) out.clientText = true;
      out.messages += r.messages ?? 0;
      if (r.view) out.views.push(r.view);
      if (r.isError || !r.view) onlyViews = false;
      results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
    }
    out.turns.push({ role: 'user', content: results });
    // A card to check, a question for the coach or a page link ends here: no more model calls.
    if (ctx.skill?.step || ctx.skill?.view || out.proposal || onlyViews) {
      out.turns.push(CARD_ANSWER);
      return out;
    }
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

export async function askSova(input: { thread: SovaThread; question: string; today: string; proxy: ProxyCall; reads: SovaReads; workout?: WorkoutInput }): Promise<{ thread: SovaThread; answer: SovaAnswer; quota?: SovaQuota | undefined }> {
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
  // A draft for a client who switched the assistant off, or left, is not sent either.
  const kept = input.workout?.draft;
  const workout = input.workout && { ...input.workout, draft: kept && kept.clients.every((c) => readable.some((x) => x.id === c.id)) ? kept : null };
  const asked: AssistantTurn[] = [...shortened(withoutOldDrafts(thread.turns)), { role: 'user', content: question }];
  // The workout tools open here, before the first call: for the coach's own words, a draft, or the answer to what Sova
  // asked. Opening them during a question costs a call and sends the whole prompt afresh.
  const opened = workout && (workout.draft || wantsWorkout(question) || askedCoach(thread.turns)) ? openerTurns(asked, workout.draft, workout.units) : [];
  const people = { today, readable, off, words: coachWords(asked, 20_000) };
  const skill = workout ? workoutSkill(workout, people) : null;
  const id = crypto.randomUUID();
  const main = await run([...asked, ...opened], {
    today,
    id,
    proxy,
    reads,
    scope: {},
    known: new Set(thread.clients),
    clientText: thread.clientText,
    skill,
    calls: ASSISTANT_LIMITS.maxCallsPerQuestion - (opened.length ? 1 : 0),
  });
  const answer: SovaAnswer = { texts: main.texts, views: main.views, read: uniq(main.read), ...(main.messages ? { messages: main.messages } : {}), card: null, error: main.error };
  // A client list never shows who turned off AI; it says how many were left out (drawing free-v1).
  if (off.length && main.views.some((v) => v.kind === 'clients')) answer.notIncluded = off.length;
  // Someone in this chat switched it off while it was open: the chat is dropped, so the next question starts clean.
  if (main.code === 'client_off') return { thread: emptyThread(), answer: { ...answer, texts: [], views: [], read: [], messages: 0 }, quota: main.quota };
  // Refused or failed part way: the thread stays as it was.
  if (main.code || main.error) return { thread, answer, quota: main.quota };

  let quota = main.quota;
  const details = uniq([...(thread.details ?? []), ...main.details]);
  if (workout && skill && (skill.step || skill.view)) {
    let step = skill.step;
    let clientText = main.clientText;
    answer.texts = [];
    answer.views = skill.view ? [skill.view] : [];
    answer.read = uniq(main.details);
    const written = (x: WorkoutStep | null) => (x && (x.kind === 'draft' || x.kind === 'which') && x.draft && x.draft.doc !== workout.draft?.doc ? x.draft : null);
    const made = written(step);
    if (made) {
      const ids = made.clients.map((c) => c.id);
      if (details.some((id) => ids.length > 1 || id !== ids[0])) {
        // The chat holds other clients' workouts or messages: the draft is written again from the coach's own words
        // and, for one client, that client's data only.
        const only = workoutSkill(workout, { ...people, only: ids });
        const words: AssistantTurn[] = [{ role: 'user', content: coachWords(asked, ASSISTANT_LIMITS.maxQuestionChars) }];
        const again = await run([...words, ...openerTurns(words, workout.draft, workout.units)], {
          today,
          id,
          proxy,
          reads,
          scope: { onlyClient: ids.length === 1 ? ids[0]! : NOBODY },
          known: new Set(),
          clientText: false,
          skill: only,
          calls: ASSISTANT_LIMITS.maxCallsPerQuestion - 1,
        });
        quota = again.quota ?? quota;
        const which = step?.kind === 'which' ? step : null;
        step = again.code || again.error ? null : only.step;
        if (which && step?.kind === 'draft') step = { ...which, draft: step.draft };
        clientText = again.clientText;
        answer.read = uniq([...answer.read, ...again.details]);
      }
    }
    const last = written(step);
    if (last && clientText) step = { ...step, draft: { ...last, tainted: true } } as WorkoutStep;
    if (step) answer.workout = step;
    else if (!skill.view) answer.texts = ['I couldn’t prepare that card. Try asking again.'];
    return { thread: { turns: main.turns, clients: uniq([...thread.clients, ...main.read]), details, clientText: main.clientText }, answer, quota };
  }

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
      const redraft = await run([{ role: 'user', content: question }], { today, id, proxy, reads, scope: { onlyClient: p.args.client_id }, known: new Set(), clientText: false });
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
    thread: { turns: main.turns, clients: uniq([...thread.clients, ...main.read]), details, clientText: thread.clientText || main.clientText },
    answer,
    quota,
  };
}
