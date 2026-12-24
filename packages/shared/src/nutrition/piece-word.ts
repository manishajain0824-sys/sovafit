// Create a food "1 piece" (MJ, 24 Dec): what one is called, and the serving label it is saved under ("bar (40 g)", which
// the lists print as "1 bar (40 g)"). No imports, so the form's payload can use it.

export type PieceChoice = 'piece' | 'bar' | 'slice' | 'own';
/** What the typed numbers are for: an amount in g or ml, or one piece. */
export type FoodMode = 'amount' | 'piece';

const READY: readonly string[] = ['piece', 'bar', 'slice'];
const UNIT_WORDS: readonly string[] = ['g', 'gram', 'grams', 'ml', 'oz', 'ounce', 'ounces', 'kg', 'lb', 'lbs'];
const WORD_MAX = 25;

/** What one is called; an own word left empty reads "piece". */
export function pieceWord(form: { piece: PieceChoice; ownWord: string }): string {
  return form.piece === 'own' ? form.ownWord.trim() || 'piece' : form.piece;
}

/** Why an own word cannot be used; null when it can. A number or a unit would read wrong in the lists ("1 2 slices", "1 g"). */
export function pieceWordProblem(word: string): string | null {
  const w = word.trim();
  if (w.length > WORD_MAX) return `Keep the word to ${WORD_MAX} characters.`;
  if (/[0-9()]/.test(w)) return 'Use a word without numbers or brackets, like katori.';
  if (UNIT_WORDS.includes(w.toLowerCase())) return 'Use a word like katori. For grams or ml, choose “An amount”.';
  return null;
}

const gramsText = (grams: number) => String(Math.round(grams * 100) / 100);

export const pieceServingLabel = (word: string, grams: number): string => `${word} (${gramsText(grams)} g)`;

/** A saved serving read back as a piece ("bar (40 g)", or an older food's "1 bar"); null when it is an amount. */
export function pieceFromServing(serving: { label: string; grams: number }): { piece: PieceChoice; ownWord: string } | null {
  const weight = ` (${gramsText(serving.grams)} g)`;
  let word = serving.label.trim();
  if (word.endsWith(weight)) word = word.slice(0, -weight.length).trim();
  if (word.startsWith('1 ')) word = word.slice(2).trim();
  if (word === '' || word.toLowerCase() === 'serving' || pieceWordProblem(word) !== null) return null;
  return READY.includes(word) ? { piece: word as PieceChoice, ownWord: '' } : { piece: 'own', ownWord: word };
}
