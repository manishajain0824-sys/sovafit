// Cookie options for the Supabase session cookies the two websites write (coach site, admin site), through
// @supabase/ssr. Its defaults are SameSite=Lax, not Secure, readable by JavaScript and 400 days, and it always writes
// maxAge 400 days whatever cookieOptions say, so the apps pass every cookie through this in their setAll.
//
// Not HttpOnly: the browser half of the site (passkey sign-in and sign-up, the authenticator set-up, Storage uploads,
// Realtime) runs the Supabase client in the page, which reads the session from document.cookie. HttpOnly would break
// all of that. The trusted-device and session-step cookies (the two-step proof) are HttpOnly.

/** Coach site: a session unused for 30 days ends (each token refresh, about hourly while in use, renews it). */
export const COACH_SESSION_COOKIE_SECONDS = 30 * 24 * 60 * 60;
/** Admin site: 12 hours. The database also caps every admin session at 12 hours from its two-step code. */
export const ADMIN_SESSION_COOKIE_SECONDS = 12 * 60 * 60;

/** "localhost" / "127.0.0.1", with or without a port: the plain-http local and CI sites. */
export function isLocalHost(host: string | null | undefined): boolean {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '');
}

export type CookieOptionsLike = { maxAge?: number; secure?: boolean; sameSite?: boolean | 'lax' | 'strict' | 'none'; [k: string]: unknown };

/** The options to write one session cookie with. `host`: the request Host (or location.host in the browser). */
export function sessionCookieOptions<T extends CookieOptionsLike>(
  options: T,
  site: { host: string | null | undefined; maxAge: number },
): Omit<T, 'secure' | 'sameSite' | 'maxAge'> & { secure: boolean; sameSite: 'lax'; maxAge: number } {
  return {
    ...options,
    secure: !isLocalHost(site.host),
    sameSite: 'lax',
    maxAge: options.maxAge === 0 ? 0 : site.maxAge,
  };
}
