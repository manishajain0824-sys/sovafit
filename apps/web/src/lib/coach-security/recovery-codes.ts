import { hmacHex } from './signing';

// Recovery codes (SEC2 step 3): 10 one-time codes like "k7f2-9xqm". 8 characters from a 31-letter alphabet without
// look-alikes (no 0/o, 1/l/i) ≈ 39.6 bits each. Only an HMAC of each code is stored, keyed with the server-only
// RECOVERY_CODE_PEPPER and bound to the user, so the table alone can't be used to guess them offline.

export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** One unbiased character: bytes 248–255 are thrown away so every letter is equally likely (248 = 8 × 31). */
function randomChar(): string {
  for (;;) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b! < 248) return ALPHABET[b! % ALPHABET.length]!;
  }
}

/** 10 fresh codes, formatted for people ("k7f2-9xqm"). */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const chars = Array.from({ length: 8 }, randomChar).join('');
    codes.add(`${chars.slice(0, 4)}-${chars.slice(4)}`);
  }
  return [...codes];
}

/** What the coach typed, made comparable: lower case, no spaces or dashes. Null when it can't be a code. */
export function normaliseRecoveryCode(input: string): string | null {
  const s = input.toLowerCase().replace(/[\s-]/g, '');
  return /^[a-z0-9]{8}$/.test(s) ? s : null;
}

/** The stored form: HMAC-SHA256(pepper, "<userId>:<normalised code>") in hex. */
export function hashRecoveryCode(pepper: string, userId: string, code: string): Promise<string> {
  const normal = normaliseRecoveryCode(code);
  if (!normal) throw new Error('not a recovery code');
  return hmacHex(pepper, `${userId}:${normal}`);
}

/** The text file behind "Download" and "Copy". */
export function recoveryCodesText(codes: string[], email: string): string {
  const head = ['CalTracker recovery codes', ...(email ? [`Account: ${email}`] : []), 'Each code works once. Use one if you lose your phone or passkey.'];
  return [...head, '', ...codes, ''].join('\n');
}
