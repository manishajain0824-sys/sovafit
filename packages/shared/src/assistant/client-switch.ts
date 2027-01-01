// "My coach's AI assistant may read my data": each client's own switch (the database decides, migration
// 20261231230000). Here: the approved words (drawing switch-v2), and spotting a switched-off client's name in the
// coach's question, so the question is answered without the model. The drawing's made-up people are a "her" and a "him";
// the app doesn't know anyone's pronouns (sex is used for the "Typical for your age" line only), so the words say "they".

export type NamedClient = { id: string; name: string };

/** Names that are also everyday words: they count only with a capital letter inside a sentence, never at its start. */
const WORD_NAMES = new Set(
  'will may mark grant bill chase hope faith grace joy rose lily daisy ivy dawn eve april june august summer autumn art pat sue rob drew rich frank jack chuck dean miles guy gene ray sky skye max penny ruby pearl crystal amber olive ginger hunter mason cooper carter parker baker gray grey lane reed wade cliff glen heath brook brooke river rain storm star angel christian earnest ernest victor major king prince duke noble justice honor harmony melody carol robin jay finn buck skip chip bob nick josh don ken lance pierce trace trip tip wren'.split(' '),
);

export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u2018\u2019]/g, "'");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? '';

function says(question: string, name: string, cautious: boolean): boolean {
  if (!name) return false;
  const found = question.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu'));
  for (const m of found) {
    if (!cautious) return true;
    const before = question.slice(0, m.index);
    const said = before.trimEnd();
    const starts = said === '' || /[.!?]$/.test(said.slice(-1)) || before.slice(said.length).includes('\n');
    if (!starts && /^\p{Lu}/u.test(m[0])) return true;
  }
  return false;
}

/**
 * The switched-off client a question names, by full name or first name; null when none. A first name shared with a
 * client Sova may read is left alone: the question may well be about that one.
 */
export function offClientNamed<T extends NamedClient>(question: string, off: readonly T[], readable: readonly NamedClient[]): T | null {
  const q = plain(question);
  const full = off.find((c) => /\s/.test(c.name.trim()) && says(q, plain(c.name.trim()), false));
  if (full) return full;
  const taken = new Set(readable.map((c) => plain(firstOf(c.name)).toLowerCase()));
  return (
    off.find((c) => {
      const first = plain(firstOf(c.name));
      return !taken.has(first.toLowerCase()) && says(q, first, WORD_NAMES.has(first.toLowerCase()));
    }) ?? null
  );
}

/** The known clients a text names, by full name; else by first name (everyone who shares it). */
export function clientsSaid<T extends NamedClient>(text: string, clients: readonly T[]): T[] {
  const q = plain(text);
  const full = clients.filter((c) => /\s/.test(c.name.trim()) && says(q, plain(c.name.trim()), false));
  const taken = new Set(full.map((c) => plain(firstOf(c.name)).toLowerCase()));
  const byFirst = clients.filter((c) => {
    const first = plain(firstOf(c.name));
    return !taken.has(first.toLowerCase()) && says(q, first, WORD_NAMES.has(first.toLowerCase()));
  });
  return [...full, ...byFirst];
}

/** Lower case, no accents, split at everything that is not a letter or a number. */
const wordsOf = (s: string): string[] => plain(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/**
 * Does a text hold any part of these people's names? Used before a question is shared, so it is stricter than
 * clientsSaid: a last name counts, and so does a name that is also a word. The database checks the same
 * (assistant_send_feedback, migration 20270101020000).
 */
export function namesAnyOf(text: string, people: readonly { name: string }[]): boolean {
  const said = new Set(wordsOf(text));
  const whole = plain(text).toLowerCase().replace(/\s+/g, ' ');
  return people.some((p) => {
    const full = plain(p.name).toLowerCase().trim().replace(/\s+/g, ' ');
    // A full name, or one in a script that is written without spaces, counts anywhere in the text.
    return wordsOf(p.name).some((w) => w.length > 1 && (said.has(w) || said.has(`${w}s`))) || (/[^ -~]| /.test(full) && whole.includes(full));
  });
}

/** A text with every known client's name taken out: full names, then first and last names on their own. */
export function withoutClientNames(text: string, clients: readonly NamedClient[], instead = 'the client'): string {
  let out = text.normalize('NFC');
  const swap = (name: string, flags: string) => {
    if (name.length > 1) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name.normalize('NFC')).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, flags), instead);
  };
  for (const c of clients) for (const n of new Set([c.name.trim(), plain(c.name.trim())])) if (/\s/.test(n)) swap(n, 'giu');
  for (const c of clients) {
    for (const part of c.name.trim().split(/\s+/)) {
      // "Will" and "press" are names and words: with a capital only, and everyday words are taken out either way.
      const word = WORD_NAMES.has(plain(part).toLowerCase());
      for (const n of new Set([part, plain(part)])) swap(n, word || part !== firstOf(c.name) ? 'gu' : 'giu');
    }
  }
  return out;
}

/** A coach whose name isn't known (never in the drawing): "Your coach" at the start of a sentence, "your coach" inside one. */
const start = (coach: string | null) => coach || 'Your coach';
const mid = (coach: string | null) => coach || 'your coach';

/** The words of the approved drawing: `coach` and `client` are first names. */
export const assistantSwitchWords = {
  rowLabel: 'My coach’s AI assistant may read my data',
  rowOn: (coach: string | null) => `Sova can read your last 7 days of workouts and your messages with ${mid(coach)}, to help them coach you.`,
  rowOff: (coach: string | null) => `Sova can’t read your data. ${start(coach)} still sees everything and coaches you as before.`,
  noticeTitle: (coach: string | null) => `${start(coach)} now has an AI assistant, Sova`,
  noticeLead: (coach: string | null) => `${start(coach)} can ask Sova about their clients. To answer, Sova may read:`,
  noticeReads: (coach: string | null) => [
    'Your name, and whether you’re active',
    'When you joined and last trained',
    'Your workouts from the last 7 days: names, done or missed',
    `Recent messages between you and ${mid(coach)}`,
  ],
  noticeNeverLabel: 'Never read:',
  noticeNever: 'Photos, documents, Apple Health readings, body measurements, your email and phone number.',
  /** Word for word on both privacy pages too (apps/web sova-words.test.tsx). */
  noticePlans: 'Sova also uses your calorie targets, meal and workout plans and food notes to build plans for your coach. Anything written in your messages is included.',
  noticeProvider: (coach: string | null) =>
    `To answer, Sovafit sends what ${mid(coach)} types and this data to Anthropic, the company behind Claude, in the United States. Anthropic says it doesn’t train its AI on it by default and normally deletes it within 30 days; content it flags for misuse can be kept longer.`,
  noticeKeep: 'Keep it on',
  noticeOff: 'Turn off for my data',
  noticeFine: (coach: string | null) => `${start(coach)} still sees your data either way. Change it any time in Profile.`,
  chip: 'Turned off AI',
  chipTip: (client: string) => `${client} turned off Sova for their data. Sova won’t read their workouts or messages, or draft for them. You still see everything.`,
  answer: (client: string) => `${client} has turned off AI for their data, so I can’t read their workouts or messages or draft a reply for them. You can write to them yourself.`,
  answerRead: (client: string) => `What Sova read: nothing for ${client}`,
} as const;
