import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The phone tests have no renderer: this reads the screen's source, as the other large-text tests do.
const screen = readFileSync(join(__dirname, '..', 'app', '(app)', 'delete-account.tsx'), 'utf8');

const deleted = readFileSync(join(__dirname, '..', 'app', 'account-deleted.tsx'), 'utf8');

describe('"Your account has been deleted" at large text', () => {
  it('scrolls when it does not fit, with the way back to sign in inside the scrolling part', () => {
    const [from, to, button] = ['<ScrollView', '</ScrollView>', 'testID="account-deleted-sign-in"'].map((s) => deleted.indexOf(s));
    expect(from).toBeGreaterThan(0);
    expect(button).toBeGreaterThan(from);
    expect(button).toBeLessThan(to);
    expect(deleted).toContain("column: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' }");
  });

  it('stops the title at the size every page title stops at', () => {
    expect(deleted).toMatch(/maxFontSizeMultiplier=\{TITLE_MAX_SCALE\} testID="account-deleted-title"/);
  });
});

describe('Delete account at large text', () => {
  it('scrolls the buttons with the page, so they never cover the field to type DELETE in', () => {
    expect(screen).toContain('const large = useLargeText();');
    expect(screen).toContain('<Screen footer={large ? undefined : footer}>');
    expect(screen.match(/\{large \? footer : null\}/g)).toHaveLength(1);
  });

  it('stops the title growing at the size every page title stops at, before "account" breaks in two', () => {
    expect(screen).toMatch(/accessibilityRole="header" maxFontSizeMultiplier=\{TITLE_MAX_SCALE\}>\s+Delete your account\?/);
  });

  it('puts them last, after the field and the password', () => {
    const inPage = screen.indexOf('{large ? footer : null}');
    expect(inPage).toBeGreaterThan(screen.indexOf('testID="delete-account-input"'));
    expect(inPage).toBeGreaterThan(screen.indexOf('testID="delete-account-password"'));
    expect(inPage).toBeLessThan(screen.indexOf('</Screen>'));
  });

  it('is the same block in both places: one delete button, off until it is ready, that only opens the question', () => {
    expect(screen.match(/testID="delete-account-confirm"/g)).toHaveLength(1);
    expect(screen).toMatch(/testID="delete-account-confirm"\s+onPress=\{\(\) => \{\s+opened\(\);\s+setAsking\(true\);\s+\}\}\s+disabled=\{!ready\}/);
    expect(screen.match(/testID="delete-account-cancel"/g)).toHaveLength(1);
  });
});

describe('the question, at every text size', () => {
  it('counts the time Yes waits from the tap, and again from when it is on show', () => {
    expect(screen).toContain('askedAt.current = performance.now();');
    expect(screen).toContain('confirm, performance.now() - askedAt.current)');
    expect(screen).toContain('onShow={opened}');
  });
});
