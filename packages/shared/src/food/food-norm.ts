// Search-text normaliser shared by the phone and web. A TypeScript twin of the SQL `private.food_norm` (20261213300000_regional_food_db.sql):
// both run the fixture list in supabase/tests/food_norm.test.sql (test/food/food-norm-sql-twin.test.ts). Change both together.
// Lowercase, accent fold (Portuguese ã ç é, Turkish ç ğ ö ş ü, İ/ı -> i), common Indian spelling variants through a small alias map,
// Devanagari kept as written (matras are combining marks, so only the Latin accent range is folded), spaces trimmed and collapsed.

/** Spelling variant -> one canonical spelling. Whole words only, so unrelated words are never swallowed. */
export const FOOD_SPELLING_ALIASES: Readonly<Record<string, string>> = {
  aloo: 'alu',
  aaloo: 'alu',
  alo: 'alu',
  daal: 'dal',
  dhal: 'dal',
  dahl: 'dal',
  dhaal: 'dal',
  panir: 'paneer',
  paner: 'paneer',
  gobhi: 'gobi',
  gobhee: 'gobi',
  chhole: 'chole',
  chhola: 'chole',
  choley: 'chole',
  rajmah: 'rajma',
  sabji: 'sabzi',
  subzi: 'sabzi',
  sabzee: 'sabzi',
  parantha: 'paratha',
  chapati: 'roti',
  chapatti: 'roti',
  phulka: 'roti',
  biriyani: 'biryani',
  briyani: 'biryani',
  khichri: 'khichdi',
  kichdi: 'khichdi',
  kichri: 'khichdi',
  idly: 'idli',
  dosai: 'dosa',
  dahi: 'dahi',
  chai: 'chai',
  chaay: 'chai',
};

const COMBINING_LATIN = /[̀-ͯ]/g;

/** Lowercase + accent-fold + alias + whitespace/punctuation tidy. Empty or null, undefined or non-string input gives ''. */
export function foodNorm(text: string | null | undefined): string {
  if (typeof text !== 'string') return '';
  // Turkish dotted/dotless i first: plain toLowerCase maps İ to i + a combining dot and leaves ı alone.
  const folded = text
    .normalize('NFC')
    .replace(/[İIı]/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_LATIN, '')
    .normalize('NFC')
    .replace(/ß/g, 'ss')
    .replace(/[-_/.,;:'’"()]+/g, ' ');
  return folded
    .split(/\s+/)
    .filter(Boolean)
    // Own keys only: a plain lookup would turn 'constructor' or 'tostring' into Object.prototype members.
    .map((w) => (Object.hasOwn(FOOD_SPELLING_ALIASES, w) ? FOOD_SPELLING_ALIASES[w]! : w))
    .join(' ');
}

/** The normalised words of a text. */
export function foodTokens(text: string): string[] {
  const n = foodNorm(text);
  return n === '' ? [] : n.split(' ');
}
