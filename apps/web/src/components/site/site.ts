import 'server-only';
import { headers } from 'next/headers';
import { COACH_HOST, GYM_PLANS, PRICE_TIERS, YEARLY_MONTHS, formatPrice } from '@caltracker/shared';
import { siteClaims, type SiteClaims } from '@/lib/marketing/claims';
import { siteEnv } from '@/lib/marketing/gate';
import { countryName, marketFor, regionFor, regionOverride, siteHref, type Region } from '@/lib/marketing/region';

/** "Log in" on the public site: the coach site's sign-in. */
export const LOG_IN_URL = `https://${COACH_HOST}/sign-in`;

export type SitePageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export type Site = {
  region: Region;
  /** A site link that keeps a ?region= override. */
  href: (path: string) => string;
  /** The visitor's country name from Cloudflare (sign-up form), or null. */
  country: string | null;
  isPublic: boolean;
  /** Claims gated on facts that aren't true yet (GST registration, a working checkout). */
  claims: SiteClaims;
};

export async function loadSite(searchParams: SitePageProps['searchParams']): Promise<Site> {
  const [q, h] = await Promise.all([searchParams, headers()]);
  const override = regionOverride(q.region);
  const cf = h.get('cf-ipcountry');
  const region = regionFor(cf, override);
  return {
    region,
    href: (path) => siteHref(path, override),
    // An override shows that country, so the owner sees what a visitor there sees.
    country: override ? (override === 'in' ? 'India' : 'United States') : countryName(cf),
    isPublic: siteEnv().isPublic,
    claims: siteClaims(),
  };
}

/**
 * A price from the shared price book by the mockup's keys: "solo.m" (monthly), "solo.y" (yearly), "gym.0" (first gym
 * plan, monthly).
 */
export function price(region: Region, key: string): string {
  const market = marketFor(region);
  const [code, part] = key.split('.');
  if (code === 'gym') {
    const plan = GYM_PLANS[Number(part)];
    if (!plan) throw new Error(`site: no gym plan ${key}`);
    return formatPrice(plan.monthlyMinor[market], market);
  }
  const tier = PRICE_TIERS.find((t) => t.code === code);
  if (!tier) throw new Error(`site: no tier ${key}`);
  return formatPrice(tier.monthlyMinor[market] * (part === 'y' ? YEARLY_MONTHS : 1), market);
}
