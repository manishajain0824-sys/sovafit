import { assert, assertEquals } from '@std/assert';
import { ASSERTION_LIFETIME_S, FCM_SCOPE, GOOGLE_TOKEN_URI, signGoogleJwt } from './google-jwt.ts';

async function throwawayRsaKey() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  let s = '';
  for (const b of der) s += String.fromCharCode(b);
  const b64 = btoa(s).match(/.{1,64}/g)!.join('\n');
  return { pem: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`, publicKey: pair.publicKey };
}

const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
const bytes = (part: string) => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

Deno.test('signs an RS256 assertion with the service-account claims, verifiable with its public key', async () => {
  const { pem, publicKey } = await throwawayRsaKey();
  const iat = 1_800_000_000;
  const jwt = await signGoogleJwt(
    { clientEmail: 'send-push-fcm@sovafit-31d87.iam.gserviceaccount.com', privateKey: pem, privateKeyId: 'kid123', tokenUri: GOOGLE_TOKEN_URI },
    iat,
  );
  const [h, c, sig] = jwt.split('.');
  assertEquals(decode(h!), { alg: 'RS256', typ: 'JWT', kid: 'kid123' });
  assertEquals(decode(c!), {
    iss: 'send-push-fcm@sovafit-31d87.iam.gserviceaccount.com',
    scope: FCM_SCOPE,
    aud: GOOGLE_TOKEN_URI,
    iat,
    exp: iat + ASSERTION_LIFETIME_S,
  });
  assert(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, bytes(sig!), new TextEncoder().encode(`${h}.${c}`)));
});
