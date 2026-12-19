// "Invite a coach" on Subscription (referrals R6): what the card shows, from the owner-only RPCs my_referrals and
// my_referral_credits (20261219600000_referrals_schema.sql). Pure, so it is unit-tested; the page and the share
// buttons only render it. Owner decisions (decisions-log 2026-12-16/18): D3 a month waits 90 days then lapses and
// still counts toward the cap; D4 cap 3, hand-given months don't count; D7 invited coaches show as "Priya S.", with
// no payment progress.
import type { ChipTone } from '@/components/ui';
import { SITE_HOST } from '@/lib/marketing/gate';
import type { Database } from '@caltracker/shared';

export type ReferralRow = Database['public']['Functions']['my_referrals']['Returns'][number];
type CreditReturn = Database['public']['Functions']['my_referral_credits']['Returns'][number];
/** The generated type says every column is a string; a month not used yet has no applied_at or period_end_after. */
export type CreditRow = Omit<CreditReturn, 'applied_at' | 'period_end_after'> & { applied_at: string | null; period_end_after: string | null };

/** Free months a coach can earn by inviting, for ever (D4). */
export const REFERRAL_CAP = 3;

/**
 * The public site for a page served on `host` (the coach site's Host). Production: the configured root domain
 * (SITE_HOST). Local and e2e: the site runs on 127.0.0.1 and the coach site on localhost, same port (as coachOrigin).
 */
export function siteOrigin(host: string | null): string {
  const m = /^(?:127\.0\.0\.1|localhost)(:\d+)?$/.exec(host ?? '');
  if (m) return `http://127.0.0.1${m[1] ?? ''}`;
  return `https://${SITE_HOST}`;
}

export function referralLink(origin: string, code: string): string {
  return `${origin}/?ref=${encodeURIComponent(code)}`;
}

export function shareMessage(link: string): string {
  return `I run my coaching on Sovafit. Try it free with my link: ${link}`;
}

/** WhatsApp's own share link: opens the app (phone) or WhatsApp Web with the message filled in. */
export function whatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export type StageView = { label: string; tone: ChipTone; reason: string | null };

/**
 * One invited coach's stage. Only three words (D7): never whether or how much they paid. The database does not say
 * why a referral did not count, so the reason is the plain rule, not the cause.
 */
export function referralStage(stage: string): StageView {
  if (stage === 'earned') return { label: 'Earned', tone: 'success', reason: null };
  if (stage === 'not_counted') {
    return { label: 'Not counted', tone: 'neutral', reason: "This sign-up didn't meet the invite rules, so it doesn't earn a month." };
  }
  return { label: 'Signed up', tone: 'info', reason: null };
}

export type MonthsSummary = {
  /** Months earned by inviting (not voided; used and lapsed ones included), at most the cap. */
  earned: number;
  cap: number;
  /** Months not used yet, soonest to lapse first (any source: a hand-given month moves the date too). */
  waiting: { id: string; expiresAt: string }[];
  /** Months that lapsed unused after 90 days. */
  lapsed: number;
};

export function monthsSummary(credits: readonly CreditRow[], now: number): MonthsSummary {
  const lapsedRow = (c: CreditRow) => c.status === 'expired' || (c.status === 'pending' && Date.parse(c.expires_at) <= now);
  const earned = credits.filter((c) => c.source === 'referral' && c.status !== 'void').length;
  const waiting = credits
    .filter((c) => (c.status === 'pending' || c.status === 'claiming') && !lapsedRow(c))
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at))
    .map((c) => ({ id: c.id, expiresAt: c.expires_at }));
  return { earned: Math.min(earned, REFERRAL_CAP), cap: REFERRAL_CAP, waiting, lapsed: credits.filter(lapsedRow).length };
}
