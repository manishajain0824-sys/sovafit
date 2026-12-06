import type { BillingMarket } from '@caltracker/shared';

// Which prices (and units in the drawn app screens) the public site shows. Visitors in India see rupees with GST and
// kilograms; everyone else dollars and pounds. Cloudflare tells us the country (CF-IPCountry). ?region=in or
// ?region=us overrides it, so the owner can check either version from anywhere; the site's links keep the override.

export type Region = 'us' | 'in';

/** Country (ISO 3166 alpha-2, from CF-IPCountry) and the ?region= override → region. */
export function regionFor(country: string | null | undefined, override: string | null | undefined): Region {
  const o = override?.trim().toLowerCase();
  if (o === 'in' || o === 'us') return o;
  return country?.trim().toUpperCase() === 'IN' ? 'in' : 'us';
}

/** The ?region= override as given, when it is one we understand. */
export function regionOverride(value: string | string[] | undefined): Region | null {
  const v = (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase();
  return v === 'in' || v === 'us' ? v : null;
}

export function marketFor(region: Region): BillingMarket {
  return region === 'in' ? 'inr' : 'usd';
}

/** A site link that keeps the ?region= override, before any #fragment. */
export function siteHref(path: string, override: Region | null): string {
  if (!override) return path;
  const i = path.indexOf('#');
  const base = i < 0 ? path : path.slice(0, i);
  const hash = i < 0 ? '' : path.slice(i);
  return `${base}${base.includes('?') ? '&' : '?'}region=${override}${hash}`;
}

/** "IN" → "India", for the sign-up form's country line. Unknown or missing: null. */
export function countryName(country: string | null | undefined): string | null {
  const code = country?.trim().toUpperCase();
  // Cloudflare sends XX (unknown) and T1 (Tor) as well.
  if (!code || !/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'T1') return null;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}
