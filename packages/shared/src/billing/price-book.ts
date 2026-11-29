// The public price list (billing spec §2, docs/superpowers/specs/2026-11-29-coach-billing-design.md), for the public
// website's pricing pages. The database's billing_tiers rows (price book 1, seeded by
// supabase/migrations/20261130000100_billing_tables.sql) are what billing charges; this mirrors them for pages that
// have no database access (billing_tiers is service-role only). A test reads that migration and fails if the two
// differ, so a price change is one migration plus this file, never one without the other.
//
// Gym plans are not sold yet (spec §2, "Coming soon"), so they are not in the database; their prices live only here.

/** Where the visitor pays: `usd` everywhere except India (`inr`, GST included). Same names as billing_market. */
export type BillingMarket = 'usd' | 'inr';
/** Same names as billing_tier. */
export type TierCode = 'free' | 'solo' | 'pro' | 'studio';

export type PriceTier = {
  code: TierCode;
  /** Shown name ("Solo"). */
  name: string;
  clientLimit: number;
  /** Price per month in minor units (cents / paise). Free is 0. */
  monthlyMinor: Record<BillingMarket, number>;
};

/** Yearly = 10 × monthly (two months free). */
export const YEARLY_MONTHS = 10;

/** Price book 1, cheapest first. */
export const PRICE_TIERS: readonly PriceTier[] = [
  { code: 'free', name: 'Free', clientLimit: 5, monthlyMinor: { usd: 0, inr: 0 } },
  { code: 'solo', name: 'Solo', clientLimit: 15, monthlyMinor: { usd: 2900, inr: 149900 } },
  { code: 'pro', name: 'Pro', clientLimit: 30, monthlyMinor: { usd: 3900, inr: 199900 } },
  { code: 'studio', name: 'Studio', clientLimit: 50, monthlyMinor: { usd: 4900, inr: 249900 } },
];

/** The trial: 30 days, every feature, Solo's client limit, no card. */
export const TRIAL_DAYS = 30;
export const TRIAL_CLIENT_LIMIT = 15;

export type GymPlan = { name: string; trainers: number; clients: number; monthlyMinor: Record<BillingMarket, number> };

/** Gym plans (spec §2): shown as "Coming soon", not sold yet. */
export const GYM_PLANS: readonly GymPlan[] = [
  { name: 'Gym Starter', trainers: 4, clients: 100, monthlyMinor: { usd: 11900, inr: 349900 } },
  { name: 'Gym Growth', trainers: 8, clients: 250, monthlyMinor: { usd: 21900, inr: 649900 } },
  { name: 'Gym Pro', trainers: 12, clients: 500, monthlyMinor: { usd: 29900, inr: 999900 } },
];

/** The tier that fits `clients` active clients, or null above the largest (more than 50: "contact us"). */
export function tierForClients(clients: number): PriceTier | null {
  return PRICE_TIERS.find((t) => clients <= t.clientLimit) ?? null;
}

/**
 * A price for people: "$29", "$2.42", "₹1,499". Whole amounts drop the decimals; rupees are always whole (paise are
 * rounded), grouped the Indian way ("₹14,990", "₹1,49,900").
 */
export function formatPrice(minor: number, market: BillingMarket): string {
  const major = minor / 100;
  if (market === 'inr') return `₹${Math.round(major).toLocaleString('en-IN')}`;
  const whole = Math.abs(major - Math.round(major)) < 0.005;
  return whole ? `$${Math.round(major).toLocaleString('en-US')}` : `$${major.toFixed(2)}`;
}
