// The sentence next to the renewal box, and the dates beside it. The words themselves live in the database
// (billing_consent_versions), so what is shown is what is saved.

export type RenewalConsentWords = { version: string; sentence: string };

const BLANKS = ['{plan}', '{period}', '{price}'] as const;

/** The sentence with its blanks filled in; null unless each of the three blanks is there exactly once and nothing else is. */
export function renewalSentence(sentence: string, v: { plan: string; period: 'month' | 'year'; price: string }): string | null {
  if (BLANKS.some((b) => sentence.split(b).length !== 2)) return null;
  const text = sentence.replace('{plan}', () => v.plan).replace('{period}', () => v.period).replace('{price}', () => v.price);
  return /[{}]/.test(text) ? null : text;
}

/** One month or year later, same time (UTC). A day the month doesn't have becomes its last one (31 January: 28 February). */
export function nextRenewal(fromMs: number, period: 'month' | 'year'): string {
  const d = new Date(fromMs);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (period === 'month' ? 1 : 12));
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString();
}
