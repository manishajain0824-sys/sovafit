import { describe, expect, it } from 'vitest';
import { needsRedraw, pinFor, pinnedPair } from './pin-colors';

describe('pinning theme colours to the in-app Appearance choice', () => {
  const divider = { light: '#E2D3C3', dark: '#49423C' };

  it('makes both halves the chosen theme, so a phone set the other way can never show the wrong one', () => {
    expect(pinnedPair(divider, 'light')).toEqual({ light: '#E2D3C3', dark: '#E2D3C3' });
    expect(pinnedPair(divider, 'dark')).toEqual({ light: '#49423C', dark: '#49423C' });
  });

  it('follows the phone again with Match my phone', () => {
    expect(pinnedPair(divider, null)).toEqual(divider);
    expect(pinFor('auto')).toBeNull();
    expect(pinFor('light')).toBe('light');
    expect(pinFor('dark')).toBe('dark');
  });
});

describe('redrawing the screens after an Appearance change', () => {
  it('redraws when the theme on screen changes', () => {
    expect(needsRedraw({ pin: 'light', scheme: 'light' }, { pin: 'dark', scheme: 'dark' })).toBe(true);
    expect(needsRedraw({ pin: null, scheme: 'dark' }, { pin: 'light', scheme: 'light' })).toBe(true);
    expect(needsRedraw({ pin: 'dark', scheme: 'dark' }, { pin: null, scheme: 'light' })).toBe(true);
  });

  it('redraws when a pin is released, even with the same theme on screen', () => {
    expect(needsRedraw({ pin: 'dark', scheme: 'dark' }, { pin: null, scheme: 'dark' })).toBe(true);
  });

  it('redraws for Match my phone → the theme already on screen, so borders stay pinned when the phone switches', () => {
    expect(needsRedraw({ pin: null, scheme: 'dark' }, { pin: 'dark', scheme: 'dark' })).toBe(true);
    expect(needsRedraw({ pin: null, scheme: 'light' }, { pin: 'light', scheme: 'light' })).toBe(true);
  });

  it("doesn't redraw when nothing changed", () => {
    expect(needsRedraw({ pin: 'light', scheme: 'light' }, { pin: 'light', scheme: 'light' })).toBe(false);
    expect(needsRedraw({ pin: null, scheme: 'dark' }, { pin: null, scheme: 'dark' })).toBe(false);
  });
});
