// Ready answers: questions Sova answers from our own code, with no AI call (plan sova-cost.md section 1, drawing
// free-v1). A strict, fixed matcher: a short question, one intent, one of a fixed list of phrasings. Anything unsure
// returns null and goes to the AI as before. No fuzzy or AI matching.
//
// Clients: the name slot must be a client's exact full name or first name. Two clients it could be: "Which one?", never
// a guess. Clients who turned off AI are never read: a question about one gets the off answer (no data), and in a
// "Which one?" they are only counted ("Not included: 1 client who turned off AI").

import { firstOf, plain, type NamedClient } from './client-switch';
import { ASSISTANT_LIMITS } from './request';
import { stripInvisible } from './text';
import { ASSISTANT_PAGES, type AssistantPageTopic } from './tools';

/** One how-to step: plain text and bold button or page names, as on the screen. */
export type LocalStep = readonly (string | { b: string })[];
export type LocalHowToTopic = 'add_exercise' | 'invite_client';

/** What to show for a question Sova can answer without AI; null = ask the AI. */
export type LocalIntent<T extends NamedClient> =
  | { kind: 'who_needs_me' }
  | { kind: 'can' }
  | { kind: 'client_week'; client: T }
  | { kind: 'off'; client: T }
  | { kind: 'which'; name: string; clients: T[]; notIncluded: number }
  | { kind: 'pick_client' }
  | { kind: 'where'; topic: AssistantPageTopic; line: string; title: string; sub: string; route: string }
  | { kind: 'how_to'; topic: LocalHowToTopic; steps: readonly LocalStep[]; title: string; sub: string; route: string };

export type LocalIntentKind = LocalIntent<NamedClient>['kind'];

/** Longest question (after tidying) a ready answer is tried for. */
const MAX_CHARS = 60;

/** Words that need judgment or more than one thing: always the AI. */
const NEEDS_AI = /\b(and|then|also|draft|write|send|reply|why|compare|versus|vs|numbers|plus)\b|[&+;]/;

const WHERE: Record<AssistantPageTopic, { line: string; title: string; sub: string; words: readonly string[] }> = {
  units: {
    line: 'Change them on your Profile page.',
    title: 'Profile',
    sub: 'Units',
    words: ['units', 'unit', 'measurement units', 'weight units', 'distance units', 'kg', 'lbs', 'kilos', 'pounds', 'kg to lbs', 'lbs to kg', 'kg or lbs', 'lbs or kg', 'km', 'miles', 'kilometres', 'kilometers'],
  },
  security: {
    line: 'Change it on your Profile page.',
    title: 'Profile',
    sub: 'Security',
    words: ['password', 'security', 'two-step sign-in', 'two-step', '2fa', 'two-factor', 'passkey', 'passkeys'],
  },
  billing: { line: 'It’s on your Subscription page.', title: 'Subscription', sub: 'Your plan', words: ['billing', 'subscription'] },
  messages: { line: 'They’re on your Messages page.', title: 'Messages', sub: 'Your chats', words: ['messages', 'chats', 'inbox'] },
  community: { line: 'It’s on your Community page.', title: 'Community', sub: 'Open the page', words: ['community'] },
  clients: { line: 'They’re on your Clients page.', title: 'Clients', sub: 'Open the page', words: ['clients', 'client list'] },
  invite_client: { line: 'Invite them from your Clients page.', title: 'Clients', sub: '+ Invite client', words: [] },
  workouts: { line: 'They’re in your Library, under Workouts.', title: 'Workouts', sub: 'Your library', words: ['workouts', 'workout library'] },
  programs: { line: 'They’re in your Library, under Programs.', title: 'Programs', sub: 'Your library', words: ['programs', 'program library'] },
  exercises: { line: 'They’re in your Library, under Exercises.', title: 'Exercises', sub: 'Your library', words: ['exercises', 'exercise library'] },
  nutrition: { line: 'It’s on your Nutrition page.', title: 'Nutrition', sub: 'Open the page', words: ['nutrition'] },
  automations: { line: 'They’re on your Automations page.', title: 'Automations', sub: 'Open the page', words: ['automations'] },
  home: { line: 'It’s the first button in the menu.', title: 'Home', sub: 'Open the page', words: ['home', 'home page'] },
  schedule: { line: 'Open it from your Home page.', title: 'Schedule', sub: 'Open the page', words: ['schedule', 'calendar'] },
  activity: { line: 'It’s on your Activity page.', title: 'Activity', sub: 'Open the page', words: ['activity'] },
  body_scan: { line: 'Add it from the client’s Metrics tab.', title: 'Clients', sub: 'Metrics', words: [] },
  log_session: { line: 'Start it from your Home page.', title: 'Home', sub: 'Log session', words: [] },
  assign_program: { line: 'Assign it from your Programs page.', title: 'Programs', sub: 'Your library', words: [] },
  calculators: { line: 'They’re in your Library, under Calculators.', title: 'Calculators', sub: 'Your library', words: ['calculators', 'calculator'] },
  planner: { line: 'It’s in your Library, under Planner.', title: 'Planner', sub: 'Your library', words: ['planner'] },
  recipes: { line: 'They’re on your Nutrition page, under Recipes.', title: 'Recipes', sub: 'Nutrition', words: ['recipes'] },
  meal_plans: { line: 'They’re on your Nutrition page, under Meal plans.', title: 'Meal plans', sub: 'Nutrition', words: ['meal plans'] },
  assessments: { line: 'They’re on your Assessments page.', title: 'Assessments', sub: 'Open the page', words: ['assessments'] },
  assessment_in_person: { line: 'It’s on your Assessments page, under In person.', title: 'In person', sub: 'Assessments', words: ['in-person assessment', 'in person assessment'] },
  inbody_scans: { line: 'They’re on your Assessments page, under InBody scans.', title: 'InBody scans', sub: 'Assessments', words: ['inbody', 'inbody scans'] },
  corrective: { line: 'It’s on your Assessments page, under Corrective.', title: 'Corrective', sub: 'Assessments', words: ['corrective'] },
  forms: { line: 'They’re on your Assessments page, under Forms.', title: 'Forms', sub: 'Assessments', words: ['forms'] },
  coaching_plans: { line: 'They’re on your Coaching Plans page.', title: 'Coaching Plans', sub: 'Open the page', words: ['coaching plans'] },
  profile: { line: 'It’s your Profile page.', title: 'Profile', sub: 'Open the page', words: ['profile'] },
  help: { line: 'It’s on the Help page.', title: 'Help', sub: 'Open the page', words: ['help page', 'help'] },
};

/** Checked against the coach website (exercises/exercise-form.tsx, clients/invite-dialog.tsx), 31 Dec 2026. */
const HOW_TO: Record<LocalHowToTopic, { page: AssistantPageTopic; title: string; sub: string; steps: readonly LocalStep[] }> = {
  add_exercise: {
    page: 'exercises',
    title: 'Exercises',
    sub: 'Your library',
    steps: [
      ['Open ', { b: 'Library' }, ', then ', { b: 'Exercises' }, '.'],
      ['Press ', { b: '+ New exercise' }, '.'],
      ['Add a name and primary muscles, then ', { b: 'Create exercise' }, '.'],
    ],
  },
  invite_client: {
    page: 'invite_client',
    title: 'Clients',
    sub: '+ Invite client',
    steps: [
      ['Open ', { b: 'Clients' }, '.'],
      ['Press ', { b: '+ Invite client' }, '.'],
      ['Add their first name, last name and email, then ', { b: 'Send invite' }, '.'],
    ],
  },
};

const WHO_NEEDS_ME = /^(who needs (me|my attention|attention)( today| now| first)?|who should i (check on|look at|focus on)( first)?( today)?)$/;
const CAN = /^(what can (you|sova) do|help|what can you help( me)? with|what do you do)$/;
const PICK_CLIENT = /^summari[sz]e (a |one )?(client's )?week$/;
const HOW_TO_RE: [RegExp, LocalHowToTopic][] = [
  [/^(how (do|can) i|how to) (add|create|make) (an? )?(new )?(custom )?exercise$/, 'add_exercise'],
  [/^(how (do|can) i|how to) (invite|add) (an? )?(new )?clients?$/, 'invite_client'],
];
const INVITE_WHERE = /^where (do|can) i (invite|add) (an? )?(new )?clients?$/;
const WHERE_RE = [
  /^where (do|can) i (go to )?(change|set|find|see|manage|edit|update|switch to|switch) (my |the )?(.+)$/,
  /^where (is|are|'s) (my |the )?(.+)$/,
];
/** "How do I change …" is a where-question for settings only. */
const SETTING_RE = /^how (do|can) i (change|set|switch to|switch|update) (my |the )?(.+)$/;
const SETTINGS: readonly AssistantPageTopic[] = ['units', 'security'];

/** Name slots, most specific first; the possessive ('s or ') is part of the pattern, never of the name. */
const CLIENT_RE = [
  /^(summari[sz]e |show me |show )?(?<n>.+?)'s? week$/,
  /^how (was|is) (?<n>.+?)'s? week( going)?$/,
  /^how did (?<n>.+?) do( this week)?$/,
  /^how('s| is) (?<n>.+?)( doing| getting on)?( this week)?$/,
];

const tidy = (q: string) =>
  plain(stripInvisible(q))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s?!.]+|[\s?!.]+$/g, '');

const same = (name: string) => plain(name.trim()).toLowerCase().replace(/\s+/g, ' ');

function whereTopic(slot: string, among: readonly AssistantPageTopic[]): AssistantPageTopic | null {
  return among.find((t) => WHERE[t].words.includes(slot)) ?? null;
}

function where<T extends NamedClient>(topic: AssistantPageTopic): LocalIntent<T> {
  const w = WHERE[topic];
  return { kind: 'where', topic, line: w.line, title: w.title, sub: w.sub, route: ASSISTANT_PAGES[topic].route };
}

/** The clients a name slot means: exact full name, or first name. Null when it names nobody. */
function resolve<T extends NamedClient>(slot: string, clients: readonly T[], off: readonly T[]): LocalIntent<T> | null {
  const full = slot.includes(' ');
  const key = (c: T) => (full ? same(c.name) : same(firstOf(c.name)));
  const r = clients.filter((c) => key(c) === slot);
  const o = off.filter((c) => key(c) === slot);
  const [one] = r;
  const [gone] = o;
  if (!one && !gone) return null;
  if (one && r.length === 1 && !gone) return { kind: 'client_week', client: one };
  if (!one && gone) return o.length === 1 ? { kind: 'off', client: gone } : null;
  const shown = (one ?? gone) as T;
  return { kind: 'which', name: full ? shown.name.trim() : firstOf(shown.name), clients: r, notIncluded: o.length };
}

/**
 * A ready answer for the coach's question, or null to ask the AI. `clients` are the clients Sova may read; `off` the
 * ones who turned off AI (never read, only named back).
 */
export function localAnswer<T extends NamedClient>(question: string, clients: readonly T[], off: readonly T[]): LocalIntent<T> | null {
  const q = tidy(question);
  if (!q || q.length > MAX_CHARS || NEEDS_AI.test(q)) return null;

  if (WHO_NEEDS_ME.test(q)) return { kind: 'who_needs_me' };
  if (CAN.test(q)) return { kind: 'can' };
  if (PICK_CLIENT.test(q)) return { kind: 'pick_client' };

  for (const [re, topic] of HOW_TO_RE) {
    if (re.test(q)) {
      const h = HOW_TO[topic];
      return { kind: 'how_to', topic, steps: h.steps, title: h.title, sub: h.sub, route: ASSISTANT_PAGES[h.page].route };
    }
  }
  if (INVITE_WHERE.test(q)) return where('invite_client');
  for (const re of WHERE_RE) {
    const slot = re.exec(q)?.at(-1);
    const topic = slot ? whereTopic(slot, Object.keys(WHERE) as AssistantPageTopic[]) : null;
    if (topic) return where(topic);
  }
  const setting = SETTING_RE.exec(q)?.at(-1);
  const settingTopic = setting ? whereTopic(setting, SETTINGS) : null;
  if (settingTopic) return where(settingTopic);

  for (const re of CLIENT_RE) {
    const slot = re.exec(q)?.groups?.n?.trim();
    if (!slot) continue;
    const found = resolve(slot, clients, off);
    if (found) return found;
  }
  // Anything else, a switched-off client named some other way included: the AI path (askSova checks off clients first).
  return null;
}

const COUNT = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const s = (n: number) => (n === 1 ? '' : 's');
const ago = (days: number) => (days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

/** The approved drawing's words (free-v1). */
export const localAnswerWords = {
  tag: 'Ready answer · no AI used',
  helpful: 'Helpful',
  notHelpful: 'Not helpful',
  askInstead: 'Ask Sova instead',
  askedInstead: 'You asked Sova instead.',
  needs: (n: number) => (n === 0 ? 'Nobody needs you today.' : `${n} client${s(n)} need${n === 1 ? 's' : ''} you today.`),
  notIncluded: (n: number) => `Not included: ${n} client${s(n)} who turned off AI.`,
  read: (what: string) => `What Sova read: ${what}`,
  readClients: (n: number) => (n === 0 ? 'your clients' : `${n} client${s(n)}`),
  readWeek: (name: string) => `${name}’s week`,
  /** `lastTrainedDays`: whole days since the last finished workout; null when never. */
  week: (name: string, done: number, planned: number, lastTrainedDays: number | null) =>
    (planned === 0 ? `${name} has no workouts planned this week` : `${name} did ${done} of ${planned} workout${s(planned)} this week`) +
    (lastTrainedDays === null ? '.' : ` and last trained ${ago(lastTrainedDays)}.`),
  openPage: 'Open their page',
  /** The week's number tiles (the drawing's Check-in tile has no data behind it yet, so it is not shown). */
  tiles: {
    workouts: 'Workouts',
    lastTrained: 'Last trained',
    done: (done: number, planned: number) => `${done} of ${planned}`,
    days: (days: number | null) => (days === null ? '30+ days' : days <= 0 ? 'Today' : `${days} day${s(days)}`),
  },
  /** The line under a client's name in "Which one?" and "Which client?". */
  lastTrained: (days: number | null) => (days === null ? 'No workouts in 30 days' : `Last trained ${ago(days)}`),
  which: (name: string, count: number) => `${COUNT[count - 2] ?? count} clients are called ${name}. Which one?`,
  pickClient: 'Which client?',
  searchClients: 'Search clients',
  off: (name: string) => `${name} has turned off AI, so Sova can’t read their data.`,
  feedback: {
    title: 'What was wrong? (optional)',
    reasons: { wrong_answer: 'Wrong answer', wrong_client: 'Wrong client', not_what_i_asked: 'Not what I asked' },
    share: 'Also share my question with Sovafit',
    notice:
      'We keep the kind of answer, your thumb and the reason you pick, linked to your account. Your question is shared only if you tick this. It may include client names; Sovafit staff can read it for 30 days. Skip keeps only your thumb.',
    /** The same words without the ones about sharing, where the question can't be shared. */
    noticeNoShare: 'We keep the kind of answer, your thumb and the reason you pick, linked to your account. Skip keeps only your thumb.',
    skip: 'Skip',
    send: 'Send',
    thanks: 'Thanks for the feedback.',
  },
  limit: {
    left: (left: number, total: number) => `${left} of ${total} uses left today. Ready answers still work.`,
    used: 'You’ve used today’s questions. Drafting needs Sova’s AI, so try again tomorrow.',
    writeYourself: 'Write it yourself',
  },
} as const;

/** Thumbs (database: assistant_feedback, 20261231290000). The kinds are the ready-answer intents, plus 'ai'. */
export const ASSISTANT_FEEDBACK_KINDS = ['who_needs_me', 'client_week', 'which', 'pick_client', 'off', 'where', 'how_to', 'can', 'ai'] as const satisfies readonly (LocalIntentKind | 'ai')[];
export type AssistantFeedbackKind = (typeof ASSISTANT_FEEDBACK_KINDS)[number];
export const ASSISTANT_FEEDBACK_REASONS = ['wrong_answer', 'wrong_client', 'not_what_i_asked'] as const;
export type AssistantFeedbackReason = (typeof ASSISTANT_FEEDBACK_REASONS)[number];
/** A shared question is stored whole, up to the assistant's own question cap. */
export const ASSISTANT_FEEDBACK_QUESTION_MAX = ASSISTANT_LIMITS.maxQuestionChars;
