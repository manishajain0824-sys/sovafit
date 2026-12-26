import { LABEL_NAMES, LABEL_UNITS, fitLabel, type LabelFields, type MealMacros } from '@caltracker/shared';

/**
 * The question when an edit makes a typed meal's label numbers too big for its macros (MJ, 24 Dec 2026): what doesn't
 * fit, all in one alert, and the numbers it is saved with after "Save without it". Null when everything still fits.
 */
export function labelFitQuestion(label: LabelFields | undefined, macros: MealMacros): { title: string; text: string; save: string; keep: LabelFields } | null {
  if (!label) return null;
  const { keep, off } = fitLabel(label, macros);
  if (off.length === 0) return null;
  const facts = off.map((o) => `${LABEL_NAMES[o.key]} (${o.value} ${LABEL_UNITS[o.key]}) is more than ${o.whole} (${o.max} g).`);
  const names = off.map((o) => LABEL_NAMES[o.key].toLowerCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('');
  return { title: "Label numbers don't fit", text: `${facts.join(' ')} Save without ${list}?`, save: off.length > 1 ? 'Save without them' : 'Save without it', keep };
}
