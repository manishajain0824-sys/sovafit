import { securityCookieOptions } from '@/lib/coach-security/tokens';

// Which coach's session the server just ended, told to the sign-in page it sends them to, so that page clears that
// coach's copies on this device (lib/device-copies.ts) and nobody else's. A minute is enough to get there. The coach's id
// only, unreadable for scripts; changed by hand it could only clear copies in that same browser.

export const ENDED_SESSION_COOKIE = 'ct-ended-session';
const FOR_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Jar = { set: (name: string, value: string, options: ReturnType<typeof securityCookieOptions>) => unknown };

/** `chosen`: the coach pressed the button in this very browser and was told about unsent work. */
export type EndedSession = { userId: string; chosen: boolean };

export function rememberEndedSession(jar: Jar, host: string | null, { userId, chosen }: EndedSession): void {
  jar.set(ENDED_SESSION_COOKIE, chosen ? `${userId}.chosen` : userId, securityCookieOptions(FOR_SECONDS, host));
}

export function endedSession(value: string | undefined): EndedSession | null {
  const [userId = '', how, ...rest] = (value ?? '').split('.');
  if (!UUID.test(userId) || rest.length > 0 || (how !== undefined && how !== 'chosen')) return null;
  return { userId, chosen: how === 'chosen' };
}
