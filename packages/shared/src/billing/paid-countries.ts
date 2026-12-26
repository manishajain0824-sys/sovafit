import type { BillingMarket } from './price-book';

// Where paid plans can't be bought yet: the EU, the UK, Iceland, Liechtenstein and Norway, plus the EU territories that
// have a country code of their own. DRAFT list: not legally reviewed yet. The database decides, at checkout
// (private.billing_country_allowed, 20261224235000_billing_renewal_consent.sql); this copy only picks the card a coach
// sees. A test fails if the two lists differ. Free keeps working everywhere, and a coach who already pays keeps the plan.
export const PAID_PLAN_BLOCKED_COUNTRIES: readonly string[] = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  'GB',
  'IS', 'LI', 'NO',
  'AX', 'GF', 'GP', 'MF', 'MQ', 'RE', 'YT',
];

/**
 * May this workspace buy a paid plan? `signupCountry` is the one saved at sign-up, never today's visit. An unknown country
 * (none saved, or Cloudflare's XX) is fine on rupees only.
 */
export function canBuyPaidPlan(signupCountry: string | null | undefined, market: BillingMarket): boolean {
  const code = (signupCountry ?? '').trim().toUpperCase();
  if (PAID_PLAN_BLOCKED_COUNTRIES.includes(code)) return false;
  if (/^[A-Z]{2}$/.test(code) && code !== 'XX') return true;
  return market === 'inr';
}
