/**
 * Wording guard. The app suggests, the coach decides: shared copy never diagnoses or treats, and a muscle mark is
 * always worded "possibly overactive / underactive". `test/wording.test.ts` scans the shared copy tables with these.
 */
const BANNED = /\b(diagnos\w*|treat(?:s|ed|ing|ment|ments)?|cures?|cured|rehab\w*|fix your|safe for)\b/gi;

/** Diagnostic or treatment words found in `text` (empty when clean). */
export function bannedWords(text: string): string[] {
  return text.match(BANNED) ?? [];
}

/** True when a muscle-mark wording does not say "possibly". */
export function lacksPossibly(text: string): boolean {
  return !/\bpossibly\b/i.test(text);
}

/** The words for a muscle mark (over / under), as the apps show them. */
export const MARK_WORDS = {
  over: 'Possibly overactive',
  under: 'Possibly underactive',
} as const;

/** Every string inside a value (strings, arrays, plain objects), for scanning copy tables. */
export function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings);
  return [];
}
