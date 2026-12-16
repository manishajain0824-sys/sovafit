import type { PlanDoc, PlanOption, PlanPackage } from './types';

export type PriceColumn = {
  key: string;
  /** "1:1" */
  code: string;
  /** "1× / week" when this option's price differs by frequency, else null. */
  frequency: string | null;
  cents: number;
  /** "per session" or "per person per session". */
  unit: string;
};

/** "per session", or "per person per session" for a shared option. */
export function unitLabel(option: Pick<PlanOption, 'people'>): string {
  return option.people > 1 ? 'per person per session' : 'per session';
}

/**
 * The price columns of one package: one per training option, or one per weekly frequency when the price differs by
 * frequency (Essential 1:1 is "$60"; Elite 1:1 is "1× / week $80 | 2× / week $75"). Options without a price are left out.
 */
export function priceColumns(pkg: Pick<PlanPackage, 'id'>, doc: Pick<PlanDoc, 'options' | 'prices'>): PriceColumn[] {
  const out: PriceColumn[] = [];
  for (const option of doc.options) {
    const rows = doc.prices
      .filter((p) => p.package_id === pkg.id && p.option_id === option.id)
      .sort((a, b) => a.sessions_per_week - b.sessions_per_week);
    if (rows.length === 0) continue;
    const unit = unitLabel(option);
    if (rows.every((r) => r.price_cents === rows[0]!.price_cents)) {
      out.push({ key: option.id, code: option.code, frequency: null, cents: rows[0]!.price_cents, unit });
    } else {
      for (const r of rows) {
        out.push({ key: `${option.id}-${r.sessions_per_week}`, code: option.code, frequency: `${r.sessions_per_week}× / week`, cents: r.price_cents, unit });
      }
    }
  }
  return out;
}

/** "$60", "$62.50"; whole amounts drop the cents. Falls back to the code and a plain number for an unknown currency. */
export function formatPlanMoney(cents: number, currency = 'USD', locale = 'en-US'): string {
  const whole = cents % 100 === 0;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(whole ? 0 : 2)}`;
  }
}

/** The headline's segments: split on " · ", the last is the accent word. */
export function headlineParts(headline: string): string[] {
  return headline.split(' · ').filter((s) => s.length > 0);
}

/** A contact link is shown only for https, mailto or tel (the database enforces the same). */
export function safeContactUrl(url: string | null): string | null {
  return url && /^(https:\/\/|mailto:|tel:)/.test(url) ? url : null;
}
