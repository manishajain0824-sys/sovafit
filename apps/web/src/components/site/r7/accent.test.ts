import { readFileSync } from 'node:fs';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';

// The public site's accent follows the mobile app's tokens (owner, 14 Dec 2026): primary / onPrimary / copperText, Light and Dark.
const css = readFileSync(new URL('./r7.module.css', import.meta.url), 'utf8');
const all = (name: string) => [...css.matchAll(new RegExp(`--${name}:(#[0-9A-Fa-f]{6})`, 'g'))].map((m) => m[1]!.toUpperCase());

describe('site accent matches the app tokens', () => {
  // Order in the file: Light, Dark (device), Dark (picked).
  const want = (k: 'primary' | 'onPrimary' | 'copperText') => [colors.light[k], colors.dark[k], colors.dark[k]].map((v) => v.toUpperCase());
  it('button fill', () => expect(all('btn')).toEqual(want('primary')));
  it('button label', () => expect(all('btn-ink')).toEqual(want('onPrimary')));
  it('accent text and marks', () => expect(all('hl')).toEqual(want('copperText')));
  it('keeps AA contrast', () => {
    const btn = all('btn'), ink = all('btn-ink'), hl = all('hl'), bg = all('bg'), card = all('card');
    for (let i = 0; i < 3; i++) {
      expect(contrastRatio(ink[i]!, btn[i]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hl[i]!, bg[i]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hl[i]!, card[i]!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
