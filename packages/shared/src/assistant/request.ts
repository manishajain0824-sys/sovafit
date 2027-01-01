import { z } from 'zod';
import { IsoDateSchema, diffDays } from '../dates/dates';
import { withoutContacts } from './contact';
import { ASSISTANT_MEAL_PROMPT, ASSISTANT_NOTES_PROMPT, ASSISTANT_SETTINGS_PROMPT, ASSISTANT_SYSTEM_PROMPT, ASSISTANT_WORKOUT_PROMPT } from './prompt';
import { stripInvisible } from './text';
import { assistantTool, assistantToolDefinitions, type AssistantSkill, type FlatObjectSchema } from './tools';

// The assistant-proxy Edge Function's pure half (design spec, section 2 item 20). The browser runs the tool loop and
// sends only the conversation; this builds the whole Messages API body on the server: fixed model, our prompt and our
// tools, an output cap, and nothing else the browser sent. Unknown fields are dropped by the schemas below. Replies
// go back filtered the same way. No database here: call counts and daily limits live in the database
// (assistant_start_call); what still needs one (the kill switch per coach) is listed in the spec item.

export const ASSISTANT_MODEL = 'claude-haiku-5-5';
export const ASSISTANT_MODELS: readonly string[] = [ASSISTANT_MODEL];

/**
 * claude-haiku-5-5 list prices, 31 Dec 2026 (platform.claude.com pricing page). $ per million tokens, which is also
 * micro-dollars per token. A prompt over longPromptTokens (cached tokens included) pays the long prices throughout.
 */
export const ASSISTANT_PRICE = {
  longPromptTokens: 100_000,
  short: { input: 0.1, cacheWrite: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, output: 0.5 },
  long: { input: 0.5, cacheWrite: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 },
  /** When the provider account runs the model in the US only. */
  usOnly: 1.1,
  /** Tokens the provider adds to the prompt itself (its tool instructions, about 290), rounded well up. */
  addedTokens: 1000,
} as const;

export const ASSISTANT_LIMITS = {
  /** Output cap per model call (thinking included). */
  maxOutputTokens: 4096,
  /** Model calls per coach question (the question's first call plus tool rounds). */
  maxCallsPerQuestion: 6,
  maxMessages: 40,
  maxQuestionChars: 2000,
  maxTextChars: 8000,
  maxToolResultChars: 12_000,
  maxBlocksPerTurn: 12,
  maxThinkingChars: 60_000,
  /** What the proxy reads from the browser. */
  maxRequestBytes: 160_000,
  /**
   * The upstream body. A token is at least one byte, so this bounds input tokens too and keeps every call under the
   * long-prompt price step.
   */
  maxUpstreamBytes: 90_000,
  /** Worst case per model call (assistantWorstCaseMicroUsd). The database refuses more (private.assistant_cap). */
  maxCostPerCallUsd: 0.02,
} as const;
export type AssistantLimits = { [K in keyof typeof ASSISTANT_LIMITS]: number };

export type AssistantRequestError = 'bad_request' | 'model_not_allowed' | 'call_cap' | 'too_large' | 'spend_cap';

type Text = { type: 'text'; text: string };
type ToolUse = { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };
type Thinking = { type: 'thinking'; thinking: string; signature: string };
type RedactedThinking = { type: 'redacted_thinking'; data: string };
type ToolResult = { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean | undefined };
export type AssistantBlock = Text | ToolUse | Thinking | RedactedThinking;
export type AssistantTurn = { role: 'user'; content: string | ToolResult[] } | { role: 'assistant'; content: AssistantBlock[] };

export interface AssistantUpstreamBody {
  model: string;
  max_tokens: number;
  system: Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }>;
  tools: Array<{ name: string; description: string; input_schema: FlatObjectSchema }>;
  tool_choice: { type: 'auto' };
  output_config: { effort: 'low' };
  cache_control: { type: 'ephemeral' };
  messages: AssistantTurn[];
}

export type BuildAssistantRequestResult =
  /** `received` is the whole checked conversation from the browser, for checks on everything in it. */
  | { ok: true; body: AssistantUpstreamBody; received: AssistantTurn[]; worstCaseMicroUsd: number; /** The client pasted notes are for. */ notesFor: string | null; /** For the token log only. */ questionId: string | null; callNumber: number }
  | { ok: false; code: AssistantRequestError };

const ToolId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const clean = (max: number) =>
  z
    .string()
    .max(max)
    .transform(stripInvisible)
    .refine((s) => s.trim().length > 0);

function schemaFor(L: AssistantLimits) {
  const toolResult = z.object({
    type: z.literal('tool_result'),
    tool_use_id: ToolId,
    // Empty is a valid answer; invisible characters are removed either way.
    content: z.string().max(L.maxToolResultChars).transform(stripInvisible),
    is_error: z.boolean().optional(),
  });
  const block = z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: clean(L.maxTextChars) }),
    z.object({
      type: z.literal('tool_use'),
      id: ToolId,
      name: z.string().refine((n) => assistantTool(n) !== undefined),
      input: z.record(z.string(), z.unknown()),
    }),
    z.object({ type: z.literal('thinking'), thinking: z.string().max(L.maxThinkingChars), signature: z.string().min(1).max(L.maxThinkingChars) }),
    z.object({ type: z.literal('redacted_thinking'), data: z.string().min(1).max(L.maxThinkingChars) }),
  ]);
  const turn = z.discriminatedUnion('role', [
    z.object({
      role: z.literal('user'),
      content: z.union([clean(L.maxQuestionChars), z.array(toolResult).min(1).max(L.maxBlocksPerTurn)]),
    }),
    z.object({ role: z.literal('assistant'), content: z.array(block).min(1).max(L.maxBlocksPerTurn) }),
  ]);
  // No workspace id: the proxy derives the caller's workspace on the server. One sent anyway is dropped.
  return z.object({
    model: z.string().optional(),
    today: IsoDateSchema,
    messages: z.array(turn).min(1).max(L.maxMessages),
    /** A random id per question, for the token log. Anything else is dropped. */
    question: z.uuid().optional().catch(undefined),
    /**
     * Lines from a coach's pasted notes that the app couldn't read: a request of its own, outside the chat, with one
     * tool. It always names the client they are for, so the switch check covers them (index.ts).
     */
    notes: z.strictObject({ client_id: z.uuid() }).optional(),
  });
}

const toolUseIds = (t: AssistantTurn | undefined): string[] =>
  t?.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])) : [];

const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));

/** The conversation's shape: user first and last, roles alternate, tool results answer exactly the calls before them. */
function wellFormed(messages: AssistantTurn[]): boolean {
  if (messages[0]?.role !== 'user' || typeof messages[0].content !== 'string') return false;
  if (messages.at(-1)?.role !== 'user') return false;
  return messages.every((m, i) => {
    if (i > 0 && messages[i - 1]!.role === m.role) return false;
    if (m.role === 'assistant') return true;
    const calls = toolUseIds(messages[i - 1]);
    if (typeof m.content === 'string') return calls.length === 0;
    return sameSet(m.content.map((r) => r.tool_use_id), calls);
  });
}

/** Model calls already made for the current question: assistant turns since the coach's last typed question. */
function callsThisQuestion(messages: AssistantTurn[]): number {
  let calls = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === 'user' && typeof m.content === 'string') break;
    if (m.role === 'assistant') calls++;
  }
  return calls;
}

const SKILLS = [
  { skill: 'workout', prompt: ASSISTANT_WORKOUT_PROMPT },
  { skill: 'meal', prompt: ASSISTANT_MEAL_PROMPT },
  { skill: 'settings', prompt: ASSISTANT_SETTINGS_PROMPT },
] as const;
/** The chat skill a tool opens or belongs to; null for the tools every chat has, the ones skills share, and pasted notes. */
export function skillOf(tool: string): Exclude<AssistantSkill, 'notes'> | null {
  if (tool === 'open_workout_builder') return 'workout';
  if (tool === 'open_meal_planner') return 'meal';
  if (tool === 'open_settings') return 'settings';
  const skill = assistantTool(tool)?.skill;
  return !skill || skill === 'any' || skill === 'notes' ? null : skill;
}

/** The turn that opened a skill, or -1. */
const openedAt = (messages: AssistantTurn[], skill: AssistantSkill): number =>
  messages.findIndex((m) => m.role === 'assistant' && m.content.some((b) => b.type === 'tool_use' && skillOf(b.name) === skill));

/** The skills opened in this chat: each one's tools and instructions are sent only from then on. */
const openSkills = (messages: AssistantTurn[]): AssistantSkill[] => SKILLS.map((s) => s.skill).filter((s) => openedAt(messages, s) >= 0);

/**
 * The API refuses a thinking block (400) unless the instructions, the tools and every earlier message are exactly as
 * they were when it was made. Opening a skill changes the first two; between questions the date, old drafts and dropped
 * old turns can change. So only this question's thinking goes back, and only from after the last skill opened. Text and
 * tool calls always stay, and what is left out is always the oldest blocks, which the API allows.
 */
function withoutStaleThinking(messages: AssistantTurn[]): AssistantTurn[] {
  const asked = messages.map((m) => m.role === 'user' && typeof m.content === 'string').lastIndexOf(true);
  const stale = Math.max(asked, ...SKILLS.map((s) => openedAt(messages, s.skill)));
  return messages.map((m, i) => {
    if (m.role !== 'assistant' || i > stale) return m;
    const content = m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking');
    // A reply cut off while thinking: an empty turn would be refused.
    return { ...m, content: content.length > 0 ? content : [{ type: 'text', text: '(No answer.)' }] };
  });
}

/**
 * What the coach typed or pasted and what the tools read (clients' messages), without email addresses and phone
 * numbers. The model's own turns stay as they are: it only saw this, and the API refuses a changed turn.
 */
const contactsOut = (m: AssistantTurn): AssistantTurn =>
  m.role === 'assistant' ? m : { ...m, content: typeof m.content === 'string' ? withoutContacts(m.content) : m.content.map((r) => ({ ...r, content: withoutContacts(r.content) })) };

/** The most a call can cost, in whole micro-dollars: every input byte a cache-write token, plus the full output cap. */
export function assistantWorstCaseMicroUsd(bytes: number, maxOutputTokens: number): number {
  const p = ASSISTANT_PRICE;
  return Math.ceil(((bytes + p.addedTokens) * p.short.cacheWrite + maxOutputTokens * p.short.output) * p.usOnly);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function buildAssistantRequest(
  raw: unknown,
  { now = new Date(), limits = ASSISTANT_LIMITS }: { now?: Date; limits?: AssistantLimits } = {},
): BuildAssistantRequestResult {
  const parsed = schemaFor(limits).safeParse(raw);
  if (!parsed.success) return { ok: false, code: 'bad_request' };
  const { model = ASSISTANT_MODEL, today, messages, question, notes } = parsed.data;
  if (!ASSISTANT_MODELS.includes(model)) return { ok: false, code: 'model_not_allowed' };
  // The coach's own today (time zones), never more than a day from the server's.
  if (Math.abs(diffDays(now.toISOString().slice(0, 10), today)) > 1) return { ok: false, code: 'bad_request' };
  if (!wellFormed(messages)) return { ok: false, code: 'bad_request' };
  // Pasted notes are one call: the lines, nothing from the chat and no second round.
  if (notes && messages.length !== 1) return { ok: false, code: 'bad_request' };
  const callsMade = callsThisQuestion(messages);
  if (callsMade >= limits.maxCallsPerQuestion) return { ok: false, code: 'call_cap' };

  const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()];
  const skills: AssistantSkill[] = notes ? ['notes'] : openSkills(messages);
  const body: AssistantUpstreamBody = {
    model,
    max_tokens: limits.maxOutputTokens,
    system: notes ? [{ type: 'text', text: ASSISTANT_NOTES_PROMPT, cache_control: { type: 'ephemeral' } }] : [
      { type: 'text', text: ASSISTANT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      ...SKILLS.filter((k) => skills.includes(k.skill)).map((k) => ({ type: 'text' as const, text: k.prompt })),
      { type: 'text', text: `Today is ${today} (${weekday}).` },
    ],
    tools: notes ? assistantToolDefinitions(skills).filter((t) => assistantTool(t.name)?.skill === 'notes') : assistantToolDefinitions(skills),
    tool_choice: { type: 'auto' },
    // Fixed for every call: changing it mid-question breaks the thinking blocks and the cache.
    output_config: { effort: 'low' },
    cache_control: { type: 'ephemeral' },
    messages: withoutStaleThinking(messages).map(contactsOut),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(body)).length;
  if (bytes > limits.maxUpstreamBytes || bytes + ASSISTANT_PRICE.addedTokens >= ASSISTANT_PRICE.longPromptTokens) return { ok: false, code: 'too_large' };
  const worstCaseMicroUsd = assistantWorstCaseMicroUsd(bytes, limits.maxOutputTokens);
  if (worstCaseMicroUsd > limits.maxCostPerCallUsd * 1e6) return { ok: false, code: 'spend_cap' };
  return { ok: true, body, received: messages, notesFor: notes?.client_id ?? null, worstCaseMicroUsd, questionId: question ?? null, callNumber: callsMade + 1 };
}

const Tokens = z.number().int().min(0);
const Billed = z.object({
  usage: z.object({
    input_tokens: Tokens,
    output_tokens: Tokens,
    cache_read_input_tokens: Tokens.nullish(),
    cache_creation_input_tokens: Tokens.nullish(),
    cache_creation: z.object({ ephemeral_1h_input_tokens: Tokens.nullish() }).nullish(),
    inference_geo: z.string().nullish(),
  }),
});

/**
 * What a provider answer cost, in whole micro-dollars rounded up, from the token counts it reports (thinking is part
 * of the output count). Null when they can't be read: the caller then keeps the worst case.
 */
export function assistantCostMicroUsd(response: unknown): number | null {
  const parsed = Billed.safeParse(response);
  if (!parsed.success) return null;
  const u = parsed.data.usage;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const write1h = Math.min(u.cache_creation?.ephemeral_1h_input_tokens ?? 0, write);
  const p = u.input_tokens + read + write > ASSISTANT_PRICE.longPromptTokens ? ASSISTANT_PRICE.long : ASSISTANT_PRICE.short;
  const cost = u.input_tokens * p.input + (write - write1h) * p.cacheWrite + write1h * p.cacheWrite1h + read * p.cacheRead + u.output_tokens * p.output;
  // Rounded to a thousandth first, so 0.1 + 0.2 style noise never adds a micro-dollar.
  return Math.ceil(Math.round(cost * (u.inference_geo === 'us' ? ASSISTANT_PRICE.usOnly : 1) * 1000) / 1000);
}

export type AssistantStop = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'stop_sequence' | 'pause_turn' | 'other';
const STOPS: readonly string[] = ['end_turn', 'tool_use', 'max_tokens', 'refusal', 'stop_sequence', 'pause_turn'];

const stopOf = (v: unknown) => (typeof v === 'string' && STOPS.includes(v) ? v : 'other') as AssistantStop;

export interface AssistantCallUsage {
  stop: AssistantStop;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  microUsd: number;
}

/** What one answered call used, for the token log: numbers and the stop reason, never text. Null when it can't be read. */
export function assistantCallUsage(response: unknown): AssistantCallUsage | null {
  const parsed = Billed.safeParse(response);
  const microUsd = assistantCostMicroUsd(response);
  if (!parsed.success || microUsd === null) return null;
  const u = parsed.data.usage;
  return {
    stop: stopOf((response as { stop_reason?: unknown }).stop_reason),
    input: u.input_tokens,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    output: u.output_tokens,
    microUsd,
  };
}

export interface AssistantReply {
  stop: AssistantStop;
  content: AssistantBlock[];
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

const UpstreamMessage = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
  stop_reason: z.string().nullable(),
  usage: z.looseObject({
    input_tokens: z.number(),
    output_tokens: z.number(),
    cache_read_input_tokens: z.number().nullish(),
    cache_creation_input_tokens: z.number().nullish(),
  }),
});

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The reply the browser gets: text (invisible characters removed), calls to registry tools, and thinking blocks (the
 * next call needs them back). Any other block is dropped. A call to a tool we don't have fails the whole reply.
 */
export function assistantReply(response: unknown): { ok: true; reply: AssistantReply } | { ok: false; code: 'bad_model_output' } {
  const parsed = UpstreamMessage.safeParse(response);
  if (!parsed.success) return { ok: false, code: 'bad_model_output' };
  const content: AssistantBlock[] = [];
  for (const b of parsed.data.content) {
    if (b.type === 'text') {
      const text = stripInvisible(str(b.text));
      if (text) content.push({ type: 'text', text });
    } else if (b.type === 'tool_use') {
      if (!assistantTool(str(b.name)) || !ToolId.safeParse(b.id).success || !isRecord(b.input)) return { ok: false, code: 'bad_model_output' };
      content.push({ type: 'tool_use', id: str(b.id), name: str(b.name), input: b.input });
    } else if (b.type === 'thinking') {
      content.push({ type: 'thinking', thinking: str(b.thinking), signature: str(b.signature) });
    } else if (b.type === 'redacted_thinking') {
      content.push({ type: 'redacted_thinking', data: str(b.data) });
    }
  }
  const u = parsed.data.usage;
  return {
    ok: true,
    reply: {
      stop: stopOf(parsed.data.stop_reason),
      content,
      usage: { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 },
    },
  };
}
