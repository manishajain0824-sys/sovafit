/**
 * What the "Log a metric" sheet holds while it is open: one typed value per metric (switching the chip never carries a
 * value over to another metric; switching back brings that metric's own value back), the metrics saved since it
 * opened (a check on their chip) and the last "Saved …" line. Several metrics can be logged before Done.
 * (Head coach, 5 Dec 2026: the muscle mass value showed under VO2 max, and the sheet closed after every save.)
 */
export type MetricDrafts<K extends string = string> = {
  /** The selected metric. */
  key: K;
  /** What was typed for each metric (none: empty). */
  values: Readonly<Partial<Record<K, string>>>;
  /** Metrics saved since the sheet opened, in order. */
  saved: readonly K[];
  /** "Saved muscle mass 70.3 lb" after the latest save, and the metric it is about (shown while that one is selected). */
  confirmation: { key: K; text: string } | null;
};

/** A fresh sheet on `key`; changing an entry starts with its value. */
export function startDrafts<K extends string>(key: K, startValue = ''): MetricDrafts<K> {
  const values: Partial<Record<K, string>> = {};
  if (startValue !== '') values[key] = startValue;
  return { key, values, saved: [], confirmation: null };
}

/** The value shown (and saved) for the selected metric. */
export function shownValue<K extends string>(d: MetricDrafts<K>): string {
  return d.values[d.key] ?? '';
}

/** Another chip: its own value (empty if nothing was typed for it). */
export function selectMetric<K extends string>(d: MetricDrafts<K>, key: K): MetricDrafts<K> {
  return key === d.key ? d : { ...d, key };
}

/** Typing changes only the selected metric's value. */
export function typeValue<K extends string>(d: MetricDrafts<K>, value: string): MetricDrafts<K> {
  return { ...d, values: { ...d.values, [d.key]: value } };
}

/**
 * `key` saved: its value is cleared, its chip gets a check, and the confirmation line shows. With `savedText` (what was
 * sent), the value is cleared only if it is still that text: anything typed while the save was on its way stays.
 */
export function markSaved<K extends string>(d: MetricDrafts<K>, key: K, confirmation: string, savedText?: string): MetricDrafts<K> {
  const values = { ...d.values };
  if (savedText === undefined || (values[key] ?? '') === savedText) delete values[key];
  return { ...d, values, saved: d.saved.includes(key) ? d.saved : [...d.saved, key], confirmation: { key, text: confirmation } };
}

/**
 * The "Saved …" line to show in place of the value's heading: only on the metric just saved, and only while its field
 * is still empty (typing the next value for it, or picking another chip, brings the metric's name back).
 */
export function shownConfirmation<K extends string>(d: MetricDrafts<K>): string | null {
  const c = d.confirmation;
  return c && c.key === d.key && shownValue(d) === '' ? c.text : null;
}

/** Typed values not saved yet (closing asks "Discard changes?"). */
export function hasUnsaved<K extends string>(d: MetricDrafts<K>): boolean {
  return Object.values<string | undefined>(d.values).some((v) => (v ?? '').trim() !== '');
}

/** "Saved muscle mass 70.3 lb", "Saved VO2 max 50.4 mL/kg/min", "Saved body fat 18 %". */
export function savedLine(word: string, value: number, unit: string): string {
  const shown = String(Math.round(value * 100) / 100);
  return `Saved ${word} ${shown}${unit ? ` ${unit}` : ''}`;
}

/**
 * Leaving this sheet for the InBody scan form ("InBody scan ›"): with typed values not saved yet it asks first
 * ("Discard unsaved values?"), else it goes straight away. `typedBefore` is the sheet's own dirty state.
 */
export function inBodyScanStep(typedBefore: boolean): 'ask' | 'go' {
  return typedBefore ? 'ask' : 'go';
}
