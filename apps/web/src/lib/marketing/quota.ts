import 'server-only';
import { siteServiceClient as service } from './service';
import type { SiteFormKind } from './site-form';

// The public site's form limits (supabase/migrations/20261130030000_site_form_quota.sql): per visitor, per email and
// daily totals (request access 40, contact + gym 30), so the forms can't flood support or spend the Resend allowance.
// The second place the coach website uses the secret key (the first is lib/coach-security/store.ts); it only ever
// calls take_/give_back_site_form_quota, which the service role alone may run (client: service.ts, shared with
// coach sign-up).
//
// The visitor's address never leaves this server as is: it is sent as an HMAC-SHA-256 keyed with SITE_FORM_IP_SALT
// (Worker secret), so the database's counters can't be matched back to an address without the salt.

/** SITE_FORM_IP_SALT when set and long enough (16+ characters), else null. */
export function visitorSalt(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.SITE_FORM_IP_SALT?.trim() ?? '';
  return s.length >= 16 ? s : null;
}

/** The visitor's address as a salted hash (hex), or null without an address. Web Crypto: works on any host. */
/**
 * What counts as one visitor: an IPv4 address, or an IPv6 /64 (one home, office or phone network gets a whole /64,
 * so counting single IPv6 addresses would let one visitor rotate through billions). Anything else as typed.
 */
export function visitorBucket(ip: string): string {
  const v = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return mapped[1]!;
  if (!v.includes(':') || !/^[0-9a-f:]+$/.test(v) || (v.match(/::/g)?.length ?? 0) > 1) return v;
  const [head = '', tail] = v.split('::');
  const left = head ? head.split(':') : [];
  const right = tail === undefined ? [] : tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  if (groups.length !== 8) return v;
  return `${groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`;
}

export async function visitorHash(ip: string | null, salt: string): Promise<string | null> {
  if (!ip) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(visitorBucket(ip)));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 'limited': this visitor or email has sent enough. 'busy': the site-wide daily total for this form is used up.
 * 'unavailable': the database can't be asked (no key, no salt, network); the caller refuses in production, so a broken
 * setup fails closed instead of sending without limits.
 */
export type QuotaResult = 'ok' | 'limited' | 'busy' | 'unavailable';

export type QuotaTicket = { form: SiteFormKind; visitor: string | null; email: string };

export async function takeSiteFormQuota(form: SiteFormKind, ip: string | null, email: string): Promise<{ result: QuotaResult; ticket: QuotaTicket | null }> {
  const db = service();
  const salt = visitorSalt();
  if (!db || !salt) return { result: 'unavailable', ticket: null };
  try {
    const ticket: QuotaTicket = { form, visitor: await visitorHash(ip, salt), email };
    const { error } = await db.rpc('take_site_form_quota', { p_form: form, p_visitor: ticket.visitor ?? '', p_email: email });
    if (!error) return { result: 'ok', ticket };
    if (error.code === 'PT429') return { result: error.message === 'site_form_busy' ? 'busy' : 'limited', ticket: null };
    return { result: 'unavailable', ticket: null };
  } catch {
    return { result: 'unavailable', ticket: null };
  }
}

/** The email did not go out: hand back what takeSiteFormQuota took. Best effort; never throws. */
export async function giveBackSiteFormQuota(ticket: QuotaTicket): Promise<void> {
  try {
    await service()?.rpc('give_back_site_form_quota', { p_form: ticket.form, p_visitor: ticket.visitor ?? '', p_email: ticket.email });
  } catch {
    // The quota resets with its window anyway.
  }
}
