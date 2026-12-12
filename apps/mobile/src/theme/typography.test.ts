import { describe, expect, it } from 'vitest';
import { fontFamilyFor } from './fonts';
import { LOG_TEXT_SCALE, LOG_TEXT_SCALE_TABLET, logMaxFontScale, logTextStyle, textStyle } from './typography';

describe('textStyle', () => {
  it('builds the phone screen title from the tokens', () => {
    expect(textStyle('screenTitle', 'phone')).toEqual({
      fontFamily: 'PlayfairDisplay_700Bold',
      fontSize: 30,
      letterSpacing: -0.3,
      color: '#292D32',
    });
  });

  it('uses the tablet size on tablets', () => {
    expect(textStyle('screenTitle', 'tablet').fontSize).toBe(32);
  });

  it('makes the note easy to read: the app font, bold, info blue, not tilted', () => {
    const hand = textStyle('hand', 'phone');
    expect(hand.fontFamily).toBe('BricolageGrotesque_700Bold');
    expect(hand.fontSize).toBe(17);
    expect(hand.color).toBe('#3F6482');
    expect(hand.transform).toBeUndefined();
  });

  it('mutes captions', () => {
    expect(textStyle('caption', 'phone').color).toBe('#41464B');
  });

  it('uses tabular figures for big numbers', () => {
    expect(textStyle('bigNumber', 'phone').fontVariant).toEqual(['tabular-nums']);
  });

  it('rounds tracking to avoid float noise', () => {
    expect(textStyle('button', 'phone').letterSpacing).toBe(0.45);
  });
});

describe('logTextStyle', () => {
  it('makes the logging pages 10% bigger, in whole points', () => {
    expect(LOG_TEXT_SCALE).toBe(1.1);
    const sizes = (['screenTitle', 'sectionHeading', 'body', 'caption', 'button'] as const).map((r) => logTextStyle(r, 'phone').fontSize);
    expect(sizes).toEqual([33, 18, 17, 13, 17]);
  });

  it('makes them 20% bigger on an iPad', () => {
    expect(LOG_TEXT_SCALE_TABLET).toBe(1.2);
    const sizes = (['screenTitle', 'sectionHeading', 'body', 'caption', 'button'] as const).map((r) => logTextStyle(r, 'tablet').fontSize);
    expect(sizes).toEqual([38, 19, 18, 14, 19]);
  });

  it('keeps everything else of the role', () => {
    const app = textStyle('caption', 'phone');
    expect(logTextStyle('caption', 'phone')).toEqual({ ...app, fontSize: 13 });
    expect(logTextStyle('bigNumber', 'phone').fontVariant).toEqual(['tabular-nums']);
  });

  it('scales tracking with the bigger size', () => {
    expect(logTextStyle('button', 'phone').letterSpacing).toBe(0.51);
  });

  it('leaves the app-wide sizes alone', () => {
    expect(textStyle('sectionHeading', 'phone').fontSize).toBe(16);
    expect(textStyle('button', 'phone').fontSize).toBe(15);
  });

  it('keeps the largest Dynamic Type size where the app cap had it', () => {
    expect(logMaxFontScale(1.4)).toBe(1.27);
    // Box numbers: 16 × 1.4 = 22.4 pt before; 18 × 1.27 = 22.86 pt now (within half a point).
    expect(Math.abs(18 * logMaxFontScale(1.4) - 16 * 1.4)).toBeLessThan(0.5);
  });
});

describe('fontFamilyFor', () => {
  it('maps family and weight to the loaded font names', () => {
    expect(fontFamilyFor('sans', 500)).toBe('BricolageGrotesque_500Medium');
    expect(fontFamilyFor('sans', 700)).toBe('BricolageGrotesque_700Bold');
    expect(fontFamilyFor('sans', 800)).toBe('BricolageGrotesque_800ExtraBold');
    expect(fontFamilyFor('hand', 700)).toBe('Caveat_700Bold');
    expect(fontFamilyFor('serif', 700)).toBe('PlayfairDisplay_700Bold');
  });

  it('keeps the logger in the sans (PO, 2026-11-23): logging numbers never use the serif', () => {
    expect(logTextStyle('bigNumber', 'phone').fontFamily).toBe('BricolageGrotesque_800ExtraBold');
    expect(textStyle('bigNumber', 'phone').fontFamily).toBe('PlayfairDisplay_700Bold');
  });
});
