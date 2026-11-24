import { describe, expect, it } from 'vitest';
import { pinFor, pinnedPair } from './pin-colors';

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
