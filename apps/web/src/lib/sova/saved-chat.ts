import { offClientNamed, type AssistantTurn } from '@caltracker/shared';
import type { SovaStop } from './limits';
import { emptyThread, type SovaAnswer, type SovaThread } from './loop';
import type { MealCard } from './meal-cards';
import { pastedWords, plural, type PasteCard } from './paste';
import type { SettingsWish } from './settings';
import type { SettingsChatCard } from './settings-cards';
import { firstName } from './skill-base';
import type { SovaClient, SovaView } from './tools';
import { whoWords, type WorkoutCard } from './workout-cards';

// What a chat with Sova leaves behind (plan 3.13): the coach's words, Sova's text and one short line per card with how
// it ended. Never a tool result, a workout, a meal, a client's food notes or the notes a coach pasted. Plain data only:
// the database calls are in lib/sova/history.ts.

export type SovaItemBody =
  /** `tap`: a button or a name was tapped, or a word the cards answer. Shown, but never part of what the AI is sent. */
  | { kind: 'me'; text: string; tap?: true }
  /** `question`: what was asked, for thumbs and "Ask Sova instead"; `asked`: that was pressed; `sent`: how its message card ended. */
  | { kind: 'sova'; answer: SovaAnswer; question?: string; asked?: boolean; sent?: CardEnd }
  /** `read`: how many clients Sova read for it. */
  | { kind: 'workout'; card: WorkoutCard; read: number }
  | { kind: 'meal'; card: MealCard; read: number }
  | { kind: 'settings'; card: SettingsChatCard; read: number }
  /** Pasted program notes, and the steps they go through. Read here, in the page (lib/sova/paste.ts). */
  | { kind: 'notes'; text: string; lines: number }
  | { kind: 'paste'; card: PasteCard; read: number }
  | { kind: 'stop'; stop: SovaStop }
  /** The coach's own questions are used up and this one needs the AI (drawing free-v1, screen 8). */
  | { kind: 'used'; who: { name: string; href: string } | null };
export type SovaItem = SovaItemBody & { id: number };

/** `unknown`: no answer came back, so it may have gone through. */
export type CardOutcome = 'open' | 'confirmed' | 'cancelled' | 'failed' | 'unknown';
export type CardEnd = { outcome: CardOutcome; at: string };
export type SavedCardKind = 'message' | 'workout' | 'meal' | 'settings' | 'notes';
export type SavedCard = { kind: SavedCardKind; title: string; body?: string; outcome: CardOutcome; /** When it ended. */ at?: string };
export type SavedMessage = { id: string; role: 'coach' | 'tap' | 'sova'; text: string } | { id: string; role: 'card'; text: ''; card: SavedCard };
export type ChatToSave = { title: string; note: string; tainted: boolean; clients: string[]; messages: SavedMessage[] };

const MAX_TEXT_BYTES = 4096;
/** The database counts a card with a few more spaces than JSON.stringify writes. */
const MAX_CARD_BYTES = 3900;
const MAX_TITLE_CHARS = 80;
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Cut to what the database takes, never through a character. */
export function clipBytes(raw: string, max: number): string {
  const text = raw.replaceAll('\u0000', '');
  if (bytes(text) <= max) return text;
  let out = '';
  let used = bytes('…');
  for (const ch of text) {
    used += bytes(ch);
    if (used > max) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}
const clipChars = (s: string, max: number) => {
  const line = [...s.replace(/\s+/g, ' ').trim()];
  return line.length <= max ? line.join('') : `${line.slice(0, max - 1).join('').trimEnd()}…`;
};
function fitCard(card: SavedCard): SavedCard {
  const c = { ...card, title: clipBytes(card.title, 300) };
  for (let max = 3600; c.body !== undefined && bytes(JSON.stringify(c)) > MAX_CARD_BYTES && max > 0; max -= 400) c.body = clipBytes(card.body!, max);
  return c;
}

/** Every client an answer shows, whatever drew it. */
const viewClients = (v: SovaView): string[] => (v.kind === 'clients' ? v.rows.map((r) => r.clientId) : v.kind === 'week' || v.kind === 'off' ? [v.clientId] : []);

/** Sova's words without the rows, tiles and links: a list of clients keeps its names, never its numbers. */
function answerText(a: SovaAnswer): string {
  const names = a.views.flatMap((v) => (v.kind === 'clients' ? v.rows.map((r) => `- ${r.name}`) : v.kind === 'week' ? [`- ${v.name}`] : []));
  const ready = a.ready;
  if (!ready) return [...a.texts.filter((t) => t.trim()), ...(a.texts.some((t) => t.trim()) ? [] : names)].join('\n\n');
  const steps = (ready.steps ?? []).map((s, i) => `${i + 1}. ${s.map((p) => (typeof p === 'string' ? p : `**${p.b}**`)).join('')}`);
  return [ready.line, steps.join('\n'), names.join('\n'), (ready.picks ?? []).map((p) => `- ${p.name}`).join('\n')].filter((t) => t).join('\n\n');
}

/** What a step of a workout, meal, settings or notes card says about the card it belongs to; null for a question. */
type Step = { kind: SavedCardKind; title: string; outcome: CardOutcome; clients: string[]; /** The same card goes on while this stays the same. */ key: string };
const forWho = (clients: readonly SovaClient[]) => (clients.length > 0 ? ` for ${whoWords(clients)}` : '');
const ids = (clients: readonly SovaClient[]) => clients.map((c) => c.id);
const sentOutcome = (d: { sent?: string; saved?: boolean; unsure?: boolean }): CardOutcome => (d.unsure ? 'unknown' : d.sent !== undefined && !d.saved ? 'failed' : 'open');

function workoutStep(card: WorkoutCard): Step | null {
  if (!('draft' in card) || !card.draft || card.kind === 'leave' || card.kind === 'more') return null;
  const d = card.draft;
  const outcome = card.kind === 'done' ? 'confirmed' : card.kind === 'cancelled' ? (d.unsure ? 'unknown' : 'cancelled') : card.kind === 'confirm' ? sentOutcome(d) : 'open';
  return { kind: 'workout', title: `${d.doc.name}${forWho(d.clients)}`, outcome, clients: ids(d.clients), key: ids(d.clients).join() };
}

function mealStep(card: MealCard): Step | null {
  if (card.kind === 'end') return { kind: 'meal', title: `End the meal plan for ${whoWords([card.client])}`, outcome: 'open', clients: [card.client.id], key: `end ${card.client.id}` };
  if (card.kind === 'ended') return { kind: 'meal', title: `End the meal plan for ${whoWords([card.client])}`, outcome: 'confirmed', clients: [card.client.id], key: `end ${card.client.id}` };
  if (!('draft' in card) || card.kind === 'leave' || card.kind === 'more') return null;
  const d = card.draft;
  if (!d) return { kind: 'meal', title: '', outcome: 'cancelled', clients: [], key: 'end' };
  const outcome = card.kind === 'done' ? 'confirmed' : card.kind === 'cancelled' ? (d.unsure ? 'unknown' : 'cancelled') : card.kind === 'confirm' ? sentOutcome(d) : 'open';
  return { kind: 'meal', title: `${d.plan.name}${forWho(d.clients)}`, outcome, clients: ids(d.clients), key: ids(d.clients).join() };
}

const WISH: Record<SettingsWish['kind'], string> = {
  calories: 'Daily target',
  temporary: 'Temporary goal',
  week: 'Week plan',
  swap: 'Workout swaps',
  swap_all: 'Workout swaps for all clients',
  units: 'Your units',
};
function settingsStep(card: SettingsChatCard): Step | null {
  if (card.kind !== 'card' && card.kind !== 'switch' && card.kind !== 'cancelled' && card.kind !== 'done' && card.kind !== 'switched') return null;
  const ask = card.kind === 'cancelled' ? card.ask : card.card.ask;
  const who = card.client ? [card.client] : [];
  const outcome = card.kind === 'cancelled' ? 'cancelled' : card.kind === 'done' || card.kind === 'switched' ? 'confirmed' : 'open';
  return { kind: 'settings', title: `${WISH[ask.kind]}${forWho(who)}`, outcome, clients: ids(who), key: `${ask.kind} ${ids(who).join()}` };
}

function pasteStep(card: PasteCard): Step | null {
  if (!('set' in card) || card.kind === 'leave' || card.kind === 'more') return null;
  const set = card.set;
  if (!set) return { kind: 'notes', title: '', outcome: 'cancelled', clients: [], key: '' };
  const results = set.drafts.map((d) => d.result);
  const given = results.filter((r) => r === 'assigned').length;
  const outcome = card.kind === 'cancelled' ? 'cancelled' : results.includes('unknown') ? 'unknown' : card.kind === 'done' || given > 0 ? 'confirmed' : results.some((r) => r === 'failed' || r === 'past') ? 'failed' : 'open';
  const n = outcome === 'confirmed' && given > 0 ? given : set.drafts.length;
  return { kind: 'notes', title: `${plural(n, 'workout')} from notes${forWho([set.client])}`, outcome, clients: [set.client.id], key: set.client.id };
}

const ends = (o: CardOutcome) => o === 'confirmed' || o === 'cancelled';

/** What a question on a card says, when Sova asks one in words. */
const asksInWords = (card: WorkoutCard | MealCard | SettingsChatCard | PasteCard): string | null => (card.kind === 'ask' ? card.question : card.kind === 'no' ? card.say : null);

/**
 * The chat as it is stored, or null while there is no question with something under it yet. `idFor` gives the same id
 * for the same key every time, so a second save changes nothing twice; `endedAt` the time an outcome was first seen.
 */
export function savedChat(items: readonly SovaItem[], thread: SovaThread, idFor: (key: string) => string, endedAt: (key: string) => string): ChatToSave | null {
  const messages: SavedMessage[] = [];
  const clients = new Set(thread.clients);
  const open: Partial<Record<SovaItem['kind'], { key: string; at: number } | undefined>> = {};
  let tainted = thread.clientText;
  for (const it of items) {
    const say = (role: 'coach' | 'tap' | 'sova', text: string) => {
      if (text.trim()) messages.push({ id: idFor(`${it.id} ${role}`), role, text: clipBytes(text.trim(), MAX_TEXT_BYTES) });
    };
    if (it.kind === 'me') say(it.tap ? 'tap' : 'coach', it.text);
    else if (it.kind === 'notes') say('tap', pastedWords(it.lines));
    else if (it.kind === 'sova') {
      const a = it.answer;
      for (const id of [...a.read, ...a.views.flatMap(viewClients), ...(a.ready?.picks ?? []).map((p) => p.clientId)]) clients.add(id);
      say('sova', answerText(a));
      if (a.card) {
        clients.add(a.card.clientId);
        tainted ||= a.card.tainted;
        const end = it.sent;
        messages.push({ id: idFor(`${it.id} card`), role: 'card', text: '', card: fitCard({ kind: 'message', title: `To ${a.card.clientName}`, body: a.card.body, outcome: end?.outcome ?? 'open', ...(end && end.outcome !== 'open' ? { at: end.at } : {}) }) });
      }
    } else if (it.kind === 'workout' || it.kind === 'meal' || it.kind === 'settings' || it.kind === 'paste') {
      say('sova', asksInWords(it.card) ?? '');
      if ('draft' in it.card && it.card.draft) tainted ||= it.card.draft.tainted;
      const step = it.kind === 'workout' ? workoutStep(it.card) : it.kind === 'meal' ? mealStep(it.card) : it.kind === 'settings' ? settingsStep(it.card) : pasteStep(it.card);
      if (!step) continue;
      for (const id of step.clients) clients.add(id);
      // The steps of one card are one line: its first step keeps the place, the newest says how it ended.
      const was = open[it.kind];
      // A card for someone else is a new one; naming the clients of the same draft is not.
      const same = was !== undefined && (step.title === '' || was.key === '' || step.key === '' || was.key === step.key || (it.kind !== 'settings' && was.key.split(',').some((k) => step.key.split(',').includes(k))));
      if (!same && step.title === '') continue;
      const at = same ? was.at : messages.length;
      const before = same ? messages[at] : undefined;
      const id = before?.id ?? idFor(`${it.id} card`);
      const title = step.title || (before?.role === 'card' ? before.card.title : '');
      const card: SavedCard = { kind: step.kind, title, outcome: step.outcome, ...(step.outcome === 'open' ? {} : { at: endedAt(`${id} ${step.outcome}`) }) };
      messages[at] = { id, role: 'card', text: '', card: fitCard(card) };
      open[it.kind] = ends(step.outcome) ? undefined : { key: step.key, at };
    }
  }
  const asked = messages.find((m) => m.role === 'coach') ?? messages.find((m) => m.role === 'card');
  if (!asked || !messages.some((m) => m.role === 'sova' || m.role === 'card')) return null;
  return { title: clipBytes(clipChars(asked.role === 'card' ? asked.card.title : asked.text, MAX_TITLE_CHARS), 400), note: noteOf(messages), tainted, clients: [...clients], messages };
}

const CARD_NAME: Record<Exclude<SavedCardKind, 'message'>, string> = { workout: 'Workout card', meal: 'Meal plan card', settings: 'Settings card', notes: 'Notes card' };
/** "Message to Sam confirmed": the last card that ended, for the list. */
export function noteOf(messages: readonly SavedMessage[]): string {
  const last = messages.filter((m) => m.role === 'card').filter((m) => m.card.outcome !== 'open' && m.card.outcome !== 'unknown').at(-1);
  if (!last) return '';
  const { kind, title, outcome } = last.card;
  return clipBytes(`${kind === 'message' ? `Message to ${firstName(title.replace(/^To /, ''))}` : CARD_NAME[kind]} ${outcome}`, 400);
}

const NOTHING: Record<SavedCardKind, string> = { message: 'Nothing was sent.', workout: 'Nothing was added.', meal: 'Nothing was added.', settings: 'Nothing was changed.', notes: 'Nothing was added.' };
export const SAVED_LABEL: Record<SavedCardKind, string> = { message: 'Saved · message', workout: 'Saved · workout', meal: 'Saved · meal plan', settings: 'Saved · settings', notes: 'Saved · workout notes' };

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (at: Date, now: Date) => Math.round((day(now) - day(at)) / 86_400_000);
const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

/** How a saved card ended, in words: the mark and the line under it. */
export function outcomeWords(card: SavedCard, now: Date): { mark: string; text: string } {
  if (card.outcome === 'confirmed') {
    const at = card.at ? new Date(card.at) : null;
    return { mark: '✓', text: at && !Number.isNaN(at.getTime()) ? `Confirmed · ${daysAgo(at, now) === 0 ? '' : `${date(at)}, `}${clock(at)}` : 'Confirmed' };
  }
  if (card.outcome === 'cancelled') return { mark: '✕', text: `Cancelled. ${NOTHING[card.kind]}` };
  if (card.outcome === 'failed') return { mark: '!', text: `Failed. ${NOTHING[card.kind]}` };
  if (card.outcome === 'unknown') return { mark: '!', text: 'No answer came back. Check the client’s page before you try again.' };
  return { mark: '', text: `${card.kind === 'message' ? 'Not sent' : 'Not confirmed'}. Ask again to make a new one.` };
}

export type ChatRow = { id: string; title: string; note: string; lastAt: string };
export type ChatGroup = { label: 'Today' | 'This week' | 'Earlier'; rows: { id: string; title: string; sub: string }[] };
/** The list as drawn: today by time, the last six days by weekday, the rest by date. Newest first. */
export function groupChats(rows: readonly ChatRow[], now: Date): ChatGroup[] {
  const groups: ChatGroup[] = (['Today', 'This week', 'Earlier'] as const).map((label) => ({ label, rows: [] }));
  for (const r of [...rows].sort((a, b) => b.lastAt.localeCompare(a.lastAt))) {
    const at = new Date(r.lastAt);
    const ago = daysAgo(at, now);
    const g = ago <= 0 ? 0 : ago < 7 ? 1 : 2;
    const when = g === 0 ? clock(at) : g === 1 ? DAYS[at.getDay()]! : date(at);
    groups[g]!.rows.push({ id: r.id, title: r.title, sub: r.note ? `${when} · ${r.note}` : when });
  }
  return groups.filter((g) => g.rows.length > 0);
}
export const savedFrom = (lastAt: string, now: Date): string => `Saved chat from ${daysAgo(new Date(lastAt), now) <= 0 ? 'today' : date(new Date(lastAt))}. Numbers may have changed: ask again for fresh ones.`;

const KEEP_QUESTIONS = 6;
const CARD_WORDS: Record<SavedCardKind, string> = { message: 'message', workout: 'workout', meal: 'meal plan', settings: 'settings', notes: 'workout notes' };
const OUTCOME_WORDS: Record<CardOutcome, string> = { open: 'was not confirmed', confirmed: 'was confirmed', cancelled: 'was cancelled', failed: 'failed, nothing changed', unknown: 'got no answer' };
const EARLIER = 'This is from an earlier chat. My answer is not shown to me: I read the data again when it is needed.';

/**
 * What a reopened chat gives the AI: the coach's own questions and how the cards ended, never Sova's old words, a name
 * or a draft (they can hold client data, or text a client wrote). A question that names a client who turned off AI since
 * is left out.
 */
export function reopenedThread(messages: readonly SavedMessage[], clients: readonly string[], tainted: boolean, off: readonly SovaClient[], readable: readonly SovaClient[]): SovaThread {
  const asked: { question: string; cards: string[] }[] = [];
  let kept = false;
  for (const m of messages) {
    if (m.role === 'coach') {
      kept = !offClientNamed(m.text, off, readable);
      if (kept) asked.push({ question: m.text, cards: [] });
    } else if (m.role === 'card' && kept) asked.at(-1)!.cards.push(`A ${CARD_WORDS[m.card.kind]} card ${OUTCOME_WORDS[m.card.outcome]}.`);
  }
  const turns = asked.slice(-KEEP_QUESTIONS).flatMap((q): AssistantTurn[] => [
    { role: 'user', content: q.question },
    { role: 'assistant', content: [{ type: 'text', text: [EARLIER, ...q.cards].join(' ') }] },
  ]);
  return { ...emptyThread(), turns, clients: [...clients], clientText: tainted };
}

/** A saved message from the database, or null when it is not one this version knows. */
export function readMessage(row: { id: string; role: string; text: string; card: unknown }): SavedMessage | null {
  if (row.role === 'coach' || row.role === 'tap' || row.role === 'sova') return { id: row.id, role: row.role, text: row.text };
  const c = row.card as Partial<Record<keyof SavedCard, unknown>> | null;
  if (row.role !== 'card' || typeof c !== 'object' || c === null || typeof c.kind !== 'string' || !(c.kind in SAVED_LABEL) || typeof c.title !== 'string' || typeof c.outcome !== 'string' || !(c.outcome in OUTCOME_WORDS)) return null;
  return { id: row.id, role: 'card', text: '', card: { kind: c.kind as SavedCardKind, title: c.title, outcome: c.outcome as CardOutcome, ...(typeof c.body === 'string' ? { body: c.body } : {}), ...(typeof c.at === 'string' ? { at: c.at } : {}) } };
}
