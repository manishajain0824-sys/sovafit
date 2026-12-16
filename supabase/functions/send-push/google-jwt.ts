// The OAuth2 service-account assertion for FCM HTTP v1 (RS256, signed with WebCrypto), exchanged at Google's token
// endpoint for a 1-hour access token. Mirrors jwt.ts (APNs, ES256). https://developers.google.com/identity/protocols/oauth2/service-account
const enc = new TextEncoder();

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
/** Google accepts an assertion valid for at most one hour. */
export const ASSERTION_LIFETIME_S = 3600;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

export type GoogleServiceAccount = { clientEmail: string; privateKey: string; privateKeyId: string; tokenUri: string };

/** The signed assertion: header {alg: RS256, typ, kid}, claims {iss, scope, aud, iat, exp}. */
export async function signGoogleJwt(sa: GoogleServiceAccount, iatSeconds: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(sa.privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', ...(sa.privateKeyId ? { kid: sa.privateKeyId } : {}) })));
  const claims = b64url(
    enc.encode(
      JSON.stringify({
        iss: sa.clientEmail,
        scope: FCM_SCOPE,
        aud: sa.tokenUri,
        iat: iatSeconds,
        exp: iatSeconds + ASSERTION_LIFETIME_S,
      }),
    ),
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64url(new Uint8Array(sig))}`;
}
