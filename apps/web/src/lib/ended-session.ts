import { securityCookieOptions } from '@/lib/coach-security/tokens';

// Which coach's session the server just ended, told to the sign-in page it sends them to, so that page clears that
// coach's copies on this device (lib/device-copies.ts) and nobody else's. A minute is enough to get there. The coach's id
// and a mark that is new each time (so the page acts on it once), unreadable for scripts; changed by hand it could only clear copies in that same browser.

export const ENDED_SESSION_COOKIE = 'ct-ended-session';
const FOR_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Jar = { set: (name: string, value: string, options: ReturnType<typeof securityCookieOptions>) => unknown };

/** `chosen`: the coach pressed the button in this very browser and was told about unsent work. */
export type EndedSession = { userId: string; chosen: boolean; mark: string };

export function rememberEndedSession(jar: Jar, host: string | null, { userId, chosen }: Omit<EndedSession, 'mark'>): void {
  jar.set(ENDED_SESSION_COOKIE, `${userId}.${chosen ? 'chosen' : 'ended'}.${crypto.randomUUID()}`, securityCookieOptions(FOR_SECONDS, host));
}

export function endedSession(value: string | undefined): EndedSession | null {
  const [userId = '', how, mark = '', ...rest] = (value ?? '').split('.');
  if (!UUID.test(userId) || !UUID.test(mark) || rest.length > 0 || (how !== 'chosen' && how !== 'ended')) return null;
  return { userId, chosen: how === 'chosen', mark };
}
