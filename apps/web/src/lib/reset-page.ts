import { APP_SCHEME, CLIENT_RESET_PATH, APP_LINK_HOST } from '@caltracker/shared';

// The page behind a client's "Reset password" email link when the app did not open it (no app installed, or a
// computer). It never spends the token: it only passes it on, in the same URL form the email used.

/** token_hash values are long hex strings; anything else is not one (same check as the app). */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

export function resetTokenFrom(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && TOKEN_SHAPE.test(value) ? value : null;
}

/** The three ways on: the app (universal link, then the custom scheme), and the website's own set-password page. */
export function resetLinks(token: string): { universal: string; fallback: string; web: string } {
  const t = encodeURIComponent(token);
  return {
    universal: `https://${APP_LINK_HOST}${CLIENT_RESET_PATH}?token_hash=${t}`,
    fallback: `${APP_SCHEME}://app/reset?token_hash=${t}`,
    web: `/auth/confirm?token_hash=${t}&type=recovery&next=/set-password`,
  };
}
