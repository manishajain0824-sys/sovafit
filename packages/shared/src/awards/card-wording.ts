/**
 * The words on the sticker card (approved mockup, 2026-12-03: sovafit-ops/mockups/sticker-card). Pure, so the
 * phone's reveal, summary, Zoo book and saved image all say the same thing.
 *
 * The rule is "never round up": a card never claims more than was lifted.
 *   under 1            "About 80% of a horse" (down to the nearest 10 %), "Less than 10% of a horse" under 0.1
 *   1 to under 1.1     "That's a whole giraffe"
 *   within 0.1 below a whole number, at any size: "almost 3 times", "almost 24 times"
 *   1.1 to under 10    one decimal, rounded down: "1.5 times", "3 times!" on a whole number
 *   10 and up          whole numbers, rounded down: "13 times!"
 * The animal's weight is rounded for reading (steps of 1 under 100, 10 under 1,000, 50 under 10,000, 100 under
 * 100,000, then 1,000), down, except on an "almost" card, where it is rounded up so a reader who checks the sum gets
 * the card's answer. The ratio is worked out in kg, so lb and kg users get the same words.
 */
import { STICKERS } from './catalogue';
import { pluralAnimal } from './ladder';
import { KG_PER_LB, groupThousands, type Units } from '../units/units';

/**
 * Reference weights for stickers that are not on the weight ladder, used only for the card's comparison. The Bull
 * (first personal best) is compared to a bull of about 1,900 lb (head coach, 2026-12-03). Kept here, not as the
 * catalogue's `weightKg`, so no earning rule (the ladder's pick) ever sees it.
 */
export const CARD_REFERENCE_WEIGHT_KG: Readonly<Record<string, number>> = {
  bull: 1900 * KG_PER_LB,
};

const byKey = new Map(STICKERS.map((s) => [s.key, s]));

/** The weight a sticker's card compares the workout to: the Bull's reference, a weight animal's own; else null. */
export function cardReferenceKg(key: string): number | null {
  const ref = CARD_REFERENCE_WEIGHT_KG[key];
  if (ref !== undefined) return ref;
  const def = byKey.get(key);
  if (!def || def.kind !== 'ladder' || def.tier === 'light' || !def.weightKg) return null;
  return def.weightKg;
}

export type TimesWording =
  | { kind: 'part'; pct: number }
  | { kind: 'whole' }
  | { kind: 'times'; text: string; almost: boolean };

const EPS = 1e-9;

/** How many times over, in words, by the never-round-up rule. */
export function timesWording(ratio: number): TimesWording {
  // A ratio a floating-point hair off a whole number (2.9999999999999996) is that number.
  const near = Math.round(ratio);
  const r = Math.abs(ratio - near) < EPS ? near : ratio;
  if (!(r >= 1)) return { kind: 'part', pct: r > 0 ? Math.floor(r * 10 + EPS) * 10 : 0 };
  if (r < 1.1) return { kind: 'whole' };
  const up = Math.ceil(r);
  if (up !== r && up - r <= 0.1 + EPS) return { kind: 'times', text: `almost ${groupThousands(String(up))} times`, almost: true };
  if (r >= 10) return { kind: 'times', text: `${groupThousands(String(Math.floor(r)))} times!`, almost: false };
  const d = Math.floor(r * 10 + EPS) / 10;
  return { kind: 'times', text: Number.isInteger(d) ? `${d} times!` : `${d} times`, almost: false };
}

/** An animal's weight rounded for reading (see the header); `up` on an "almost" card. */
export function readingWeight(value: number, up: boolean): number {
  const step = value < 1 ? 0.01 : value < 100 ? 1 : value < 1000 ? 10 : value < 10000 ? 50 : value < 100000 ? 100 : 1000;
  const n = up ? Math.ceil(value / step - EPS) : Math.floor(value / step + EPS);
  return Math.round(n * step * 100) / 100;
}

/** "giraffe", "humpback whale", "T. rex": a sticker name inside a sentence. */
export function cardAnimalName(name: string): string {
  return /^[A-Z]\.\s/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
}

const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

export type CardTextPart = { text: string; bold?: boolean };

/**
 * The comparison on a weight card: "The equivalent of a bull (≈ 1,900 lb) **almost 10 times**". `lead: 'you'`
 * starts it "You lifted …" (the Bull, whose card first says why it was earned); with `who` it names that person
 * instead ("Luis lifted …", a shared card in the feed). Empty without a total or a weight.
 */
export function equivalenceParts(
  totalKg: number,
  animalKg: number,
  name: string,
  unit: Units,
  opts: { lead?: 'equivalent' | 'you'; who?: string } = {},
): { ratio: number; parts: CardTextPart[] } {
  if (!(totalKg > 0) || !(animalKg > 0)) return { ratio: 0, parts: [] };
  const ratio = totalKg / animalKg;
  const t = timesWording(ratio);
  const almost = t.kind === 'times' && t.almost;
  const weight = readingWeight(unit === 'lb' ? animalKg / KG_PER_LB : animalKg, almost);
  const animal = cardAnimalName(name);
  const a = `${article(animal)} ${animal} (≈ ${groupThousands(String(weight))} ${unit})`;
  const you = opts.lead === 'you';
  const lifted = `${opts.who ?? 'You'} lifted`;
  switch (t.kind) {
    case 'part': {
      const amount = t.pct ? `${you ? 'about' : 'About'} ${t.pct}%` : `${you ? 'less' : 'Less'} than 10%`;
      return { ratio, parts: [{ text: `${you ? `${lifted} ` : ''}${amount} of ${a}.` }] };
    }
    case 'whole':
      return { ratio, parts: [{ text: you ? `${lifted} ${a.replace(/^an? /, 'a whole ')}!` : `That’s ${a.replace(/^an? /, 'a whole ')}!` }] };
    case 'times':
      return { ratio, parts: [{ text: `${you ? `${lifted} the` : 'The'} equivalent of ${a} ` }, { text: t.text, bold: true }] };
  }
}

/** equivalenceParts as one plain string (tests, screen readers). */
export function equivalenceText(...args: Parameters<typeof equivalenceParts>): string {
  return equivalenceParts(...args)
    .parts.map((p) => p.text)
    .join('');
}

/** The reveal's headline by the same rule: "Almost 10 Bulls", "1.5 Giraffes", "80% of a Horse". */
export function multipleText(ratio: number, name: string): string {
  const t = timesWording(ratio);
  if (t.kind === 'part') return t.pct ? `${t.pct}% of ${article(name)} ${name}` : `Less than 10% of ${article(name)} ${name}`;
  if (t.kind === 'whole') return `1 ${name}`;
  const count = t.text.replace(/^almost /, '').replace(/ times!?$/, '');
  return `${t.almost ? 'Almost ' : ''}${count} ${pluralAnimal(name)}`;
}
