import { ASSISTANT_LIMITS, assistantTool, asksWhoWaits, cannotDoLine, clientsSaid, editsMessage, offClientNamed, skillOf, wantsMealPlan, wantsMessage, wantsSettings, wantsWorkout, type AssistantBlock, type AssistantReply, type AssistantTurn, type SendMessageToolArgs } from '@caltracker/shared';
import { howToSteps } from './how-to';
import { UNAVAILABLE, type SovaQuota } from './limits';
import type { SovaReady } from './ready';
import { offView, runReadTool, type SovaClient, type SovaReads, type SovaView, type ToolScope } from './tools';
import { mealOpenerTurns, mealSkill, type MealInput, type MealStep, type SovaMealDraft } from './meal';
import { settingsOpenerTurns, settingsSkill, type SettingsInput, type SettingsStep } from './settings';
import { askedSkill, coachWords, skillPeople, withoutOldDrafts, type SkillContext, type SovaSkill } from './skill-base';
import { openerTurns, workoutSkill, type SovaDraft, type WorkoutInput, type WorkoutStep } from './workout';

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
export type ProxyCall = (body: { today: string; question: string; clients: string[]; messages: AssistantTurn[]; /** Lines from pasted notes, for this client (paste.ts). */ notes?: { client_id: string } }) => Promise<ProxyAnswer>;

/** The conversation so far, and which clients' data it holds (every read is tagged). */
export type SovaThread = {
  turns: AssistantTurn[];
  clients: string[];
  /** The clients whose workouts or messages it holds, not only their names. */
  details?: string[];
  /** The clients it holds anything of but a name in the client list: `details`, and what a skill read or drafted. */
  data?: string[];
  clientText: boolean;
  /** The message card shown last, as the coach saw it. */
  draft?: SovaCardSpec;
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
  /** The meal plan skill's. */
  meal?: MealStep;
  /** The settings skill's. */
  settings?: SettingsStep;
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
  /** The clients it read anything of but a name in the client list. */
  data: Set<string>;
  /** Messages sent to the model. */
  messages: number;
  clientText: boolean;
  /** The first valid send_message call, and what this run had read by then. */
  proposal: { id: string; args: ProposedSend; data: Set<string>; clientText: boolean } | null;
  error: string | null;
  /** The proxy's code behind `error`. */
  code?: string;
  /** The latest count the proxy gave. */
  quota?: SovaQuota;
};

export type SkillName = 'workout' | 'meal' | 'settings';
type Skills = { workout: SovaSkill<WorkoutStep> | null; meal: SovaSkill<MealStep> | null; settings: SovaSkill<SettingsStep> | null };
const NO_SKILLS: Skills = { workout: null, meal: null, settings: null };
const SKILL_NAMES: readonly SkillName[] = ['workout', 'meal', 'settings'];
const stopped = (s: Skills): SkillName | null => SKILL_NAMES.find((n) => s[n]?.step || s[n]?.view) ?? null;

/** Reads of more than a client's name. */
const DETAIL_READS: readonly string[] = ['who_needs_me_today', 'get_client_week', 'get_client_messages'];
/** The thread must end on an answer: the card's words are ours, so the model is not asked for any. */
const CARD_ANSWER: AssistantTurn = { role: 'assistant', content: [{ type: 'text', text: 'Shown to the coach.' }] };
/** Tools whose view is the whole answer, so the model is not asked for a sentence about it. */
const VIEW_IS_ANSWER: readonly string[] = ['find_page', 'what_i_can_do'];
/** Except a page Help has steps for: the model is asked once more, to give those steps (never its own). */
const hasSteps = (c: { name: string; input: unknown }): boolean =>
  c.name === 'find_page' && howToSteps(String((c.input as { topic?: unknown } | null)?.topic)) !== null;
/** A scope that reads no client at all. */
const NOBODY = 'nobody';

/** Words on the way to the answer: sentences about how Sova works inside are left out. */
const withoutInside = (text: string): string =>
  text
    .split(/(?<=[.!?:])\s+/)
    .filter((s) => !/\b(clients?|their|her|his)(['’]s?)?( \w+)? ids?\b|\bclient list\b|\b[a-z]+_[a-z_]+\b/i.test(s))
    .join(' ');

const uniq = (xs: Iterable<string>) => [...new Set(xs)];

/**
 * Runs model calls until the model stops asking for tools, or the per-question cap. Read tools run here; a send_message
 * call never runs: its checked arguments come back as a proposal, and the question ends there, with the card.
 */
async function run(turns: AssistantTurn[], ctx: { today: string; id: string; proxy: ProxyCall; reads: SovaReads; scope: ToolScope; known: Set<string>; clientText: boolean; skills?: Skills; active?: SkillName | null; calls?: number }): Promise<RunResult> {
  const out: RunResult = { turns: [...turns], texts: [], views: [], read: new Set(), details: new Set(), data: new Set(), messages: 0, clientText: ctx.clientText, proposal: null, error: null };
  const contextClients = new Set(ctx.known);
  const skills: Skills = ctx.skills ?? NO_SKILLS;
  // Finding a client and asking the coach belong to the skill used last.
  let active = ctx.active ?? null;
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
    const before = { texts: out.texts.length, read: out.data.size > 0 };
    for (const b of content) if (b.type === 'text') out.texts.push(b.text);
    const calls = content.filter((b): b is Extract<AssistantBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (calls.length === 0) return out;
    const results = [];
    for (const c of calls) {
      if (!VIEW_IS_ANSWER.includes(c.name) || hasSteps(c)) onlyViews = false;
      const tool = assistantTool(c.name);
      active = skillOf(c.name) ?? active;
      const skill = tool?.skill || skillOf(c.name) ? skills[active ?? 'workout'] : null;
      if (skill) {
        const r = out.proposal || stopped(skills) ? { content: JSON.stringify({ error: 'one_card_at_a_time' }), isError: true, clientIds: [] } : await skill.run(c.name, c.input);
        for (const id of r.clientIds) {
          out.read.add(id);
          out.data.add(id);
          contextClients.add(id);
        }
        results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
        continue;
      }
      if (tool?.kind === 'confirm') {
        const parsed = tool.args.safeParse(c.input);
        const okFor = parsed.success && (!ctx.scope.onlyClient || (parsed.data as ProposedSend).client_id === ctx.scope.onlyClient);
        if (!okFor || out.proposal || stopped(skills)) {
          results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify({ error: out.proposal || stopped(skills) ? 'one_card_at_a_time' : 'bad_arguments' }), is_error: true });
          continue;
        }
        out.proposal = { id: c.id, args: parsed.data as ProposedSend, data: new Set(out.data), clientText: out.clientText };
        results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify({ result: CARD_DRAWN }) });
        continue;
      }
      const r = await runReadTool(c.name, c.input, ctx.reads, ctx.scope);
      for (const id of r.clientIds) {
        out.read.add(id);
        contextClients.add(id);
        if (DETAIL_READS.includes(c.name)) out.details.add(id);
        if (c.name !== 'list_clients') out.data.add(id);
      }
      if (r.clientText) out.clientText = true;
      out.messages += r.messages ?? 0;
      if (r.view) out.views.push(r.view);
      if (r.isError || !r.view) onlyViews = false;
      results.push({ type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
    }
    out.turns.push({ role: 'user', content: results });
    // A card to check, a question for the coach or a page link ends here: no more model calls.
    if (stopped(skills) || out.proposal || onlyViews) {
      out.turns.push(CARD_ANSWER);
      return out;
    }
    // The model goes on, so this was not its answer. Before anything was read it can only be talk about looking.
    const onTheWay = out.texts.splice(before.texts);
    if (before.read) out.texts.push(...onTheWay.map(withoutInside).filter((t) => t.trim()));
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

/** The chat with the draft on the card in place of the one that was thrown away. Its thinking is not sent again (shortened). */
const withBody = (turns: AssistantTurn[], id: string, body: string): AssistantTurn[] =>
  turns.map((t) => (t.role === 'assistant' ? { ...t, content: t.content.map((b) => (b.type === 'tool_use' && b.id === id ? { ...b, input: { ...b.input, body } } : b)) } : t));

/**
 * A chat of its own for a message to one client: what the coach typed, and the draft for that client the coach is
 * looking at, so "make it shorter" has something to work on. Nothing that was read about anyone else.
 */
function oneClientTurns(asked: AssistantTurn[], question: string, draft: SovaCardSpec | null): AssistantTurn[] {
  const before = draft ? coachWords(asked.slice(0, -1), ASSISTANT_LIMITS.maxQuestionChars) : '';
  if (!draft || !before.trim()) return [{ role: 'user', content: coachWords(asked, ASSISTANT_LIMITS.maxQuestionChars) }];
  const id = 'sova_last_draft';
  return [
    { role: 'user', content: before },
    { role: 'assistant', content: [{ type: 'tool_use', id, name: 'send_message', input: { client_id: draft.clientId, body: draft.body } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: JSON.stringify({ result: CARD_DRAWN }) }] },
    CARD_ANSWER,
    { role: 'user', content: question },
  ];
}

/** What the loop needs from a skill to keep other clients' data out of its drafts. */
type Adapter<Step> = {
  skill(ctx: SkillContext): SovaSkill<Step>;
  opener(before: AssistantTurn[]): AssistantTurn[];
  /** The clients a draft this answer wrote is for; null when it wrote none. */
  writtenFor(step: Step | null): string[] | null;
  /** The step of the draft written again, in place of the first one. */
  again(first: Step | null, second: Step | null): Step | null;
  tainted(step: Step): Step;
};

function workoutAdapter(input: WorkoutInput): Adapter<WorkoutStep> {
  const written = (x: WorkoutStep | null): SovaDraft | null => (x && (x.kind === 'draft' || x.kind === 'which') && x.draft && x.draft.doc !== input.draft?.doc ? x.draft : null);
  return {
    skill: (ctx) => workoutSkill(input, ctx),
    opener: (before) => openerTurns(before, input.draft, input.units),
    writtenFor: (step) => written(step)?.clients.map((c) => c.id) ?? null,
    again: (first, second) => (first?.kind === 'which' && second?.kind === 'draft' ? { ...first, draft: second.draft } : second),
    tainted(step) {
      const draft = written(step);
      return draft ? ({ ...step, draft: { ...draft, tainted: true } } as WorkoutStep) : step;
    },
  };
}

function mealAdapter(input: MealInput): Adapter<MealStep> {
  const draftIn = (x: MealStep | null): SovaMealDraft | null => (x?.kind === 'draft' || x?.kind === 'swap' ? x.draft : (x?.kind === 'which' || x?.kind === 'nobody') && x.then.to === 'draft' ? x.then.draft : null);
  const written = (x: MealStep | null) => {
    const d = draftIn(x);
    return d && d.plan !== input.draft?.plan ? d : null;
  };
  return {
    skill: (ctx) => mealSkill(input, ctx),
    opener: (before) => mealOpenerTurns(before, input.draft),
    writtenFor(step) {
      const d = written(step);
      return d && uniq([...d.clients.map((c) => c.id), ...d.pending.flatMap((p) => p.people.map((r) => r.client.id))]);
    },
    again: (_, second) => second,
    tainted(step) {
      const d = written(step);
      if (!d) return step;
      const draft = { ...d, tainted: true };
      return step.kind === 'draft' || step.kind === 'swap' ? { ...step, draft } : ({ ...step, then: { to: 'draft', draft } } as MealStep);
    },
  };
}

/** A settings card holds only the coach's own typed numbers and checked choices, no words: there is nothing to write again. */
const settingsAdapter = (input: SettingsInput): Adapter<SettingsStep> => ({
  skill: (ctx) => settingsSkill(input, ctx),
  opener: (before) => settingsOpenerTurns(before, input.card),
  writtenFor: () => null,
  again: (_, second) => second,
  tainted: (step) => step,
});

export async function askSova(input: {
  thread: SovaThread;
  question: string;
  today: string;
  proxy: ProxyCall;
  reads: SovaReads;
  workout?: WorkoutInput;
  meal?: MealInput;
  settings?: SettingsInput;
  /** The skill whose draft is on screen. */
  active?: SkillName | null;
}): Promise<{ thread: SovaThread; answer: SovaAnswer; quota?: SovaQuota | undefined }> {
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
  const canRead = (c: SovaClient) => readable.some((x) => x.id === c.id);
  const adapters: { workout: Adapter<WorkoutStep> | null; meal: Adapter<MealStep> | null; settings: Adapter<SettingsStep> | null } = { workout: null, meal: null, settings: null };
  const drafts = { workout: false, meal: false, settings: false };
  if (input.workout) {
    const kept = input.workout.draft;
    const draft = kept?.clients.every(canRead) ? kept : null;
    drafts.workout = !!draft;
    adapters.workout = workoutAdapter({ ...input.workout, draft });
  }
  if (input.meal) {
    const kept = input.meal.draft;
    const draft = kept?.clients.every(canRead) ? { ...kept, pending: kept.pending.map((p) => ({ ...p, people: p.people.filter((r) => canRead(r.client)) })) } : null;
    drafts.meal = !!draft;
    adapters.meal = mealAdapter({ ...input.meal, draft });
  }
  if (input.settings) {
    const kept = input.settings.card;
    const card = kept && (!kept.client || canRead(kept.client)) ? kept : null;
    drafts.settings = !!card;
    adapters.settings = settingsAdapter({ ...input.settings, card });
  }
  const asked: AssistantTurn[] = [...shortened(withoutOldDrafts(thread.turns)), { role: 'user', content: question }];
  // A skill's tools open here, before the first call: for the coach's own words, the answer to what Sova asked, or the
  // draft on screen. Opening them during a question costs a call and sends the whole prompt afresh.
  const onScreen = input.active ?? (drafts.workout ? 'workout' : drafts.meal ? 'meal' : drafts.settings ? 'settings' : null);
  const wanted: SkillName | null = adapters.settings && wantsSettings(question) ? 'settings' : wantsMealPlan(question) ? 'meal' : wantsWorkout(question) ? 'workout' : (askedSkill(thread.turns) ?? (onScreen && drafts[onScreen] ? onScreen : null));
  const opens = wanted && adapters[wanted] ? wanted : null;
  const opened = opens ? adapters[opens]!.opener(asked) : [];
  const people: SkillContext = { today, readable, off, words: coachWords(asked, 20_000) };
  const skills: Skills = { workout: adapters.workout?.skill(people) ?? null, meal: adapters.meal?.skill(people) ?? null, settings: adapters.settings?.skill(people) ?? null };
  const lastUsed = asked.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' ? (skillOf(b.name) ?? []) : [])) : [])).at(-1) ?? null;
  const id = crypto.randomUUID();
  // Who this chat holds data of, a draft on screen included: none of it may reach a message to someone else.
  const onDrafts = [...(drafts.workout ? input.workout!.draft!.clients : []), ...(drafts.meal ? input.meal!.draft!.clients : []), ...(drafts.settings && input.settings!.card!.client ? [input.settings!.card!.client] : [])].map((c) => c.id);
  const held = uniq([...(thread.data ?? thread.clients), ...onDrafts]);
  const draftFor = (clientId: string) => (thread.draft?.clientId === clientId ? thread.draft : null);
  const aboutOne = (to: SovaClient) => {
    const draft = draftFor(to.id);
    // What the coach typed earlier about someone else is left out too.
    const noName = skillPeople({ ...people, words: '' });
    const words = asked.filter((t, i) => t.role === 'user' && typeof t.content === 'string' && (i === asked.length - 1 || noName.namesSomeoneElse([t.content], [], [to], 'message') === null));
    const check = skillPeople({ ...people, words: [coachWords(words, 20_000), draft?.body ?? ''].join('\n') });
    return {
      turns: oneClientTurns(words, question, draft),
      ctx: { today, id, proxy, reads, scope: { onlyClient: to.id }, known: new Set([to.id]), clientText: draft?.tainted ?? false },
      /** Names no other client, unless the coach did in the words it was written from. */
      clean: (body: string) => check.namesSomeoneElse([body], [], [to], 'message') === null,
    };
  };
  // A message to one client the coach named, or a change to the one just drafted, in a chat that holds someone else's
  // data: written apart from the start, so it is written once.
  const said = clientsSaid(question, readable);
  const meant = said.length === 1 && (wantsMessage(question) || (editsMessage(question) && draftFor(said[0]!.id))) ? said[0]!.id : said.length === 0 && editsMessage(question) ? thread.draft?.clientId : undefined;
  const meantClient = readable.find((c) => c.id === meant);
  const only = !opens && meantClient && clientsSaid(question, off).length === 0 && held.some((x) => x !== meantClient.id) ? aboutOne(meantClient) : null;
  const main = only ? await run(only.turns, only.ctx) : await run([...asked, ...opened], {
    today,
    id,
    proxy,
    reads,
    scope: { waiting: asksWhoWaits(question) },
    known: new Set(thread.clients),
    clientText: thread.clientText,
    skills,
    active: opens ?? lastUsed,
    calls: ASSISTANT_LIMITS.maxCallsPerQuestion - (opened.length ? 1 : 0),
  });
  const mainTurns = only ? [...asked, ...main.turns.slice(only.turns.length)] : main.turns;
  const clients = uniq([...thread.clients, ...(only ? [meant!] : []), ...main.read]);
  const data = uniq([...held, ...main.data]);
  const answer: SovaAnswer = { texts: main.texts, views: main.views, read: uniq(main.read), ...(main.messages ? { messages: main.messages } : {}), card: null, error: main.error };
  // A client list never shows who turned off AI; it says how many were left out (drawing free-v1).
  if (off.length && main.views.some((v) => v.kind === 'clients')) answer.notIncluded = off.length;
  // Someone in this chat switched it off while it was open: the chat is dropped, so the next question starts clean.
  if (main.code === 'client_off') return { thread: emptyThread(), answer: { ...answer, texts: [], views: [], read: [], messages: 0 }, quota: main.quota };
  // Refused or failed part way: the thread stays as it was.
  if (main.code || main.error) return { thread, answer, quota: main.quota };

  let quota = main.quota;
  let details = uniq([...(thread.details ?? []), ...main.details]);
  /** Words of ours above a link the model gave instead of an answer. */
  const routes = main.views.flatMap((v) => (v.kind === 'link' && !v.person ? [v.href] : []));
  const cannot = !main.proposal && !stopped(skills) && routes.length > 0 && !main.texts.some((t) => t.trim()) ? cannotDoLine(question, routes, !!opens) : null;
  if (cannot) {
    answer.texts = [cannot];
    mainTurns[mainTurns.length - 1] = { role: 'assistant', content: [{ type: 'text', text: cannot }] };
  }
  /** A skill's card. Other clients' workouts and messages never reach a draft, and a client's own words are marked. */
  async function settle<Step>(name: SkillName, a: Adapter<Step>, skill: SovaSkill<Step>): Promise<Step | null> {
    let step = skill.step;
    let clientText = main.clientText;
    answer.texts = [];
    answer.views = skill.view ? [skill.view] : [];
    answer.read = uniq(main.details);
    const ids = a.writtenFor(step);
    if (ids && details.some((id) => ids.length !== 1 || id !== ids[0])) {
      // The chat holds other clients' workouts or messages: the draft is written again from the coach's own words
      // and, for one client, that client's data only.
      const alone = a.skill({ ...people, only: ids });
      const words: AssistantTurn[] = [{ role: 'user', content: coachWords(asked, ASSISTANT_LIMITS.maxQuestionChars) }];
      const again = await run([...words, ...a.opener(words)], {
        today,
        id,
        proxy,
        reads,
        scope: { onlyClient: ids.length === 1 ? ids[0]! : NOBODY },
        known: new Set(),
        clientText: false,
        skills: { ...NO_SKILLS, [name]: alone },
        active: name,
        calls: ASSISTANT_LIMITS.maxCallsPerQuestion - 1,
      });
      quota = again.quota ?? quota;
      step = again.code || again.error ? null : a.again(step, alone.step);
      clientText = again.clientText;
      // The draft in the chat now holds what was read for it.
      if (step) details = uniq([...details, ...again.details]);
      answer.read = uniq([...answer.read, ...again.details]);
    }
    if (step && clientText) step = a.tainted(step);
    if (!step && !skill.view) answer.texts = ['I couldn’t prepare that card. Try asking again.'];
    return step;
  }
  const skillCard = stopped(skills);
  if (skillCard) {
    if (skillCard === 'workout') {
      const step = await settle('workout', adapters.workout!, skills.workout!);
      if (step) answer.workout = step;
    } else if (skillCard === 'meal') {
      const step = await settle('meal', adapters.meal!, skills.meal!);
      if (step) answer.meal = step;
    } else {
      const step = await settle('settings', adapters.settings!, skills.settings!);
      if (step) answer.settings = step;
    }
    return { thread: { turns: mainTurns, clients, details, data, clientText: main.clientText }, answer, quota };
  }

  const p = main.proposal;
  let turns = mainTurns;
  if (p) {
    const to = (await reads.clients().catch(() => [])).find((c) => c.id === p.args.client_id);
    // The client list holds only names, so it alone is no reason to write again, unless one of them is in the draft.
    const others = !only && ([...held, ...p.data].some((x) => x !== p.args.client_id) || (!!to && skillPeople(people).namesSomeoneElse([p.args.body], [], [to], 'message') !== null));
    if (!to || (only && !only.clean(p.args.body))) {
      // Not a current client of this workspace, or the words name another one: no card.
    } else if (!others) {
      answer.card = { clientId: to.id, clientName: to.name, body: p.args.body, tainted: p.clientText };
    } else {
      // The chat holds other clients' data: write the draft again in a fresh context that sees only this client's
      // data and the coach's own words (plan 3.7, G18). Its texts are not shown; only its card is.
      const apart = aboutOne(to);
      const redraft = await run(apart.turns, apart.ctx);
      quota = redraft.quota ?? quota;
      const q = redraft.proposal;
      if (!redraft.code && !redraft.error && q && apart.clean(q.args.body)) {
        answer.card = { clientId: to.id, clientName: to.name, body: q.args.body, tainted: q.clientText };
        turns = withBody(mainTurns, p.id, q.args.body);
        // The draft in the chat now holds what was read for it.
        details = uniq([...details, ...redraft.details]);
        for (const x of redraft.read) if (!answer.read.includes(x)) answer.read.push(x);
      }
    }
    if (!answer.card) answer.texts = [...answer.texts.filter((t) => t.trim()), 'I couldn’t prepare that card. Try asking again.'];
  }
  const shown = answer.card;
  const draft = shown ?? (p ? thread.draft : undefined);
  return {
    thread: { turns, clients: uniq([...clients, ...(shown ? [shown.clientId] : [])]), details, data: uniq([...data, ...(shown ? [shown.clientId] : [])]), clientText: thread.clientText || main.clientText || !!shown?.tainted, ...(draft ? { draft } : {}) },
    answer,
    quota,
  };
}
