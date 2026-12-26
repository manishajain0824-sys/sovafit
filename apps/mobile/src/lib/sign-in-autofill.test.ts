import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The iPhone offers a saved password at sign-in (MJ, 24 Dec 2026, app ideas item 10). The fields render natively, so
// what each one tells the phone is pinned in the source. Only the two sign-in fields may ask for a saved password.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** Every `<TextField ... />` of a screen, keyed by its testID. */
const fields = (source: string) =>
  Object.fromEntries((source.match(/<TextField\b[\s\S]*?\n {6,}\/>/g) ?? []).map((f) => [/testID="([^"]+)"/.exec(f)?.[1] ?? '?', f]));
const kinds = (field: string | undefined) => (field?.match(/textContentType="[^"]+"|autoComplete=(?:"[^"]+"|\{[^}]+\})/g) ?? []).sort();

describe('saved passwords on the sign-in screens', () => {
  const signIn = fields(read('../app/(auth)/sign-in.tsx'));

  it('sign-in: the email is the account name and the password is the saved password, on iPhone', () => {
    expect(kinds(signIn['email-input'])).toContain('textContentType="username"');
    expect(kinds(signIn['password-input'])).toContain('textContentType="password"');
  });

  it('sign-in: Android is told the same as before', () => {
    expect(kinds(signIn['email-input'])).toContain("autoComplete={Platform.OS === 'android' ? 'email' : undefined}");
    expect(kinds(signIn['password-input'])).toContain("autoComplete={Platform.OS === 'android' ? 'current-password' : undefined}");
  });

  it('sign-up and reset ask for a NEW password only, so a saved one is never offered or overwritten there', () => {
    for (const path of ['../app/invite/[token].tsx', '../app/app/reset.tsx']) {
      const source = read(path);
      const passwordFields = Object.values(fields(source)).filter((f) => /\n\s+password\n/.test(f));
      expect(passwordFields.length).toBeGreaterThan(0);
      for (const f of passwordFields) expect(kinds(f)).toEqual(['autoComplete="new-password"', 'textContentType="newPassword"']);
      expect(source).not.toMatch(/textContentType="(password|username)"|autoComplete="(current-password|username)"/);
    }
  });

  it('forgot password asks for an email address only', () => {
    const source = read('../app/(auth)/forgot-password.tsx');
    expect(source).toContain('textContentType="emailAddress"');
    expect(source).not.toMatch(/textContentType="(password|username|newPassword)"/);
  });
});
