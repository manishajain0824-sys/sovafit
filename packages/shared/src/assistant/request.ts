import { z } from 'zod';
import { IsoDateSchema, diffDays } from '../dates/dates';
import { ASSISTANT_MEAL_PROMPT, ASSISTANT_SYSTEM_PROMPT, ASSISTANT_WORKOUT_PROMPT } from './prompt';
import { stripInvisible } from './text';
import { assistantTool, assistantToolDefinitions, type AssistantSkill, type FlatObjectSchema } from './tools';

// The assistant-proxy Edge Function's pure half (design spec, section 2 item 20). The browser runs the tool loop and
// sends only the conversation; this builds the whole Messages API body on the server: fixed model, our prompt and our
// tools, an output cap, and nothing else the browser sent. Unknown fields are dropped by the schemas below. Replies
// go back filtered the same way. No database here: call counts and daily limits live in the database
// (assistant_take_call); what still needs one (the kill switch per coach) is listed in the spec item.

export const ASSISTANT_MODEL = 'claude-haiku-5-5';
export const ASSISTANT_MODELS: readonly string[] = [ASSISTANT_MODEL];

/** $ per million tokens, for prompts up to the long-prompt step (claude-haiku-5-5 list prices, 31 Dec 2026). */
export const ASSISTANT_PRICE = { cacheWritePerM: 0.125, outputPerM: 0.5, longPromptTokens: 100_000 } as const;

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
  /** Worst case per model call: every input byte a cache-write token, plus the full output cap. */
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
  cache_control: { type: 'ephemeral' };
  messages: AssistantTurn[];
}

export type BuildAssistantRequestResult =
  /** `received` is the whole checked conversation from the browser, for checks on everything in it. */
  | { ok: true; body: AssistantUpstreamBody; received: AssistantTurn[]; worstCaseUsd: number }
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
] as const;
/** The skill a tool opens or belongs to; null for the tools every chat has and the ones skills share. */
export function skillOf(tool: string): AssistantSkill | null {
  if (tool === 'open_workout_builder') return 'workout';
  if (tool === 'open_meal_planner') return 'meal';
  const skill = assistantTool(tool)?.skill;
  return !skill || skill === 'any' ? null : skill;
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

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function buildAssistantRequest(
  raw: unknown,
  { now = new Date(), limits = ASSISTANT_LIMITS }: { now?: Date; limits?: AssistantLimits } = {},
): BuildAssistantRequestResult {
  const parsed = schemaFor(limits).safeParse(raw);
  if (!parsed.success) return { ok: false, code: 'bad_request' };
  const { model = ASSISTANT_MODEL, today, messages } = parsed.data;
  if (!ASSISTANT_MODELS.includes(model)) return { ok: false, code: 'model_not_allowed' };
  // The coach's own today (time zones), never more than a day from the server's.
  if (Math.abs(diffDays(now.toISOString().slice(0, 10), today)) > 1) return { ok: false, code: 'bad_request' };
  if (!wellFormed(messages)) return { ok: false, code: 'bad_request' };
  if (callsThisQuestion(messages) >= limits.maxCallsPerQuestion) return { ok: false, code: 'call_cap' };

  const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()];
  const skills = openSkills(messages);
  const body: AssistantUpstreamBody = {
    model,
    max_tokens: limits.maxOutputTokens,
    system: [
      { type: 'text', text: ASSISTANT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      ...SKILLS.filter((k) => skills.includes(k.skill)).map((k) => ({ type: 'text' as const, text: k.prompt })),
      { type: 'text', text: `Today is ${today} (${weekday}).` },
    ],
    tools: assistantToolDefinitions(skills),
    tool_choice: { type: 'auto' },
    cache_control: { type: 'ephemeral' },
    messages: withoutStaleThinking(messages),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(body)).length;
  if (bytes > limits.maxUpstreamBytes || bytes >= ASSISTANT_PRICE.longPromptTokens) return { ok: false, code: 'too_large' };
  const worstCaseUsd = (bytes * ASSISTANT_PRICE.cacheWritePerM + limits.maxOutputTokens * ASSISTANT_PRICE.outputPerM) / 1e6;
  if (worstCaseUsd > limits.maxCostPerCallUsd) return { ok: false, code: 'spend_cap' };
  return { ok: true, body, received: messages, worstCaseUsd };
}

export type AssistantStop = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'stop_sequence' | 'pause_turn' | 'other';
const STOPS: readonly string[] = ['end_turn', 'tool_use', 'max_tokens', 'refusal', 'stop_sequence', 'pause_turn'];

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
  const stop = parsed.data.stop_reason ?? '';
  const u = parsed.data.usage;
  return {
    ok: true,
    reply: {
      stop: (STOPS.includes(stop) ? stop : 'other') as AssistantStop,
      content,
      usage: { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 },
    },
  };
}
