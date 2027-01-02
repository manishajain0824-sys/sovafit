import { describe, expect, it } from 'vitest';
import { statusScrimShown } from './status-scrim';

describe('status bar strip over a full-bleed screen', () => {
  it('shows on Android once the content has scrolled', () => {
    expect(statusScrimShown('android', true, 12)).toBe(true);
  });
  it('stays away at the top, so the hero photo reaches the edge', () => {
    expect(statusScrimShown('android', true, 0)).toBe(false);
  });
  it('is not needed where the safe area already holds the top', () => {
    expect(statusScrimShown('android', false, 200)).toBe(false);
  });
  it('never shows on iPhone', () => {
    expect(statusScrimShown('ios', true, 200)).toBe(false);
  });
});
