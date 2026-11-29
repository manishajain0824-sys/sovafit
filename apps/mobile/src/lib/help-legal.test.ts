import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HELP_LEGAL_ROWS, SIGN_IN_LEGAL_LINKS, deviceLabel, helpMailto, releaseLabel, versionLine } from './help-legal';

const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

describe('Settings: HELP & LEGAL rows', () => {
  it('lists Help & feedback, Privacy policy and Terms of use, in the board’s order', () => {
    expect(HELP_LEGAL_ROWS.map((r) => [r.testID, r.label, r.detail ?? null])).toEqual([
      ['settings-help', 'Help & feedback', 'Email support@sovafit.app'],
      ['settings-privacy', 'Privacy policy', null],
      ['settings-terms', 'Terms of use', null],
    ]);
  });

  it('opens the public web pages for privacy and terms', () => {
    const url = Object.fromEntries(HELP_LEGAL_ROWS.map((r) => [r.key, r.url]));
    expect(url.privacy).toBe('https://sovafit.app/privacy');
    expect(url.terms).toBe('https://sovafit.app/terms');
    expect(url.help).toBeUndefined();
  });

  it('emails support with the app version and device, and nothing personal', () => {
    const url = helpMailto('1.0.0 (3)', 'iPhone 15, iOS 26.1');
    expect(url.startsWith('mailto:support@sovafit.app?subject=Sovafit%20help&body=')).toBe(true);
    expect(new URL(url).searchParams.get('body')).toBe('\n\n---\nApp: iOS app\nVersion: 1.0.0 (3)\nDevice: iPhone 15, iOS 26.1');
  });
});

describe('version and device', () => {
  it('reads the version with its build number, as on the board', () => {
    expect(releaseLabel('1.0.0', '3')).toBe('1.0.0 (3)');
    expect(versionLine(releaseLabel('1.0.0', '3'))).toBe('Sovafit 1.0.0 (3)');
  });

  it('leaves out a missing build number, and never shows an empty version', () => {
    expect(releaseLabel('1.0.0', null)).toBe('1.0.0');
    expect(releaseLabel(null, null)).toBe('unknown');
  });

  it('names the device and its system', () => {
    expect(deviceLabel('iPhone 15', 'iOS', '26.1')).toBe('iPhone 15, iOS 26.1');
    expect(deviceLabel(null, 'iPadOS', '26.1')).toBe('Unknown device, iPadOS 26.1');
    expect(deviceLabel(null, null, null)).toBe('Unknown device');
  });
});

describe('sign-in legal links', () => {
  it('links Privacy and Terms', () => {
    expect(SIGN_IN_LEGAL_LINKS).toEqual([
      { testID: 'sign-in-privacy', label: 'Privacy', url: 'https://sovafit.app/privacy' },
      { testID: 'sign-in-terms', label: 'Terms', url: 'https://sovafit.app/terms' },
    ]);
  });
});

// No component renderer runs under vitest here, so these check the screens wire the tested pieces in.
describe('screens', () => {
  it('Settings shows HELP (help, terms & privacy, version) above Sign out, and Delete account only under Privacy', () => {
    const settings = source('app/(app)/settings.tsx');
    const help = settings.indexOf('title="Help"');
    const signOut = settings.indexOf('testID="sign-out"');
    expect(help).toBeGreaterThan(-1);
    expect(settings.indexOf('testID="settings-version"')).toBeGreaterThan(help);
    expect(signOut).toBeGreaterThan(help);
    expect(settings).toContain('openHelpLegal(');
    expect(settings).toContain('askToSignOut('); // asks "Sign out of Sovafit?" first (sign-out-prompt.ts)
    expect(settings).not.toContain('delete-account');
    expect(source('app/(app)/privacy.tsx')).toContain("router.push('/delete-account')");
  });

  it('the sign-in screen shows the Privacy and Terms links', () => {
    expect(source('app/(auth)/sign-in.tsx')).toContain('<LegalLinks');
    expect(source('components/legal-links.tsx')).toContain('SIGN_IN_LEGAL_LINKS.map');
  });
});
