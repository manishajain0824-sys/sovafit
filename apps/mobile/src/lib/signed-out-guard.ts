/** The only database reads and calls a signed-out person may make (the grants to `anon` in supabase/migrations). */
const OPEN_TO_ALL = ['/rest/v1/app_config', '/rest/v1/rpc/get_invite_preview'];

/**
 * With no session (signed out, or a sign-in that cannot be refreshed right now) supabase-js sends the public key as
 * the sign-in, and the database refuses every such call with 401. Screens, timers and queues still waiting would keep
 * asking, so those calls fail here and never leave the phone. They fail the way a dropped connection does: queued
 * saves wait and go after the next sign-in, and nothing saved on the phone is forgotten. Sign-in itself and edge
 * functions are not touched.
 */
export function holdSignedOutCalls(publicKey: string, send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.split('?')[0] ?? '';
    const signedOut = new Headers(init?.headers).get('authorization') === `Bearer ${publicKey}`;
    if (!signedOut || !path.includes('/rest/v1/') || OPEN_TO_ALL.some((open) => path.endsWith(open))) return send(input, init);
    throw new TypeError('Network request failed');
  };
}
