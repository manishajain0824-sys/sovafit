import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { androidFitProps, androidSubLines, androidTabBarHeight } from './android-layout';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('Android tab bar height (3-button navigation)', () => {
  it('fits the icon and label above the system buttons', () => {
    // item padding 5 + icon 30 + label margin 4 + label line + 5
    expect(androidTabBarHeight('android', 48, 1, 12)).toBe(48 + 62);
    expect(androidTabBarHeight('android', 48, 1.3, 12)).toBe(48 + 68);
  });
  it('stops growing where the labels stop (1.4)', () => {
    expect(androidTabBarHeight('android', 48, 2, 12)).toBe(androidTabBarHeight('android', 48, 1.4, 12));
  });
  it('leaves iPhone, and an Android screen with no inset, as they were', () => {
    expect(androidTabBarHeight('ios', 34, 1.3, 12)).toBeNull();
    expect(androidTabBarHeight('android', 0, 1.3, 12)).toBeNull();
  });
  it('is used by the tab bar', () => {
    expect(read('app/(app)/(tabs)/_layout.tsx')).toContain('androidTabBarHeight(Platform.OS, bottomInset, fontScale, typeScale.caption.size.phone)');
  });
});

describe('Android large text (1.3): labels shrink to fit', () => {
  it('only on Android with bigger text', () => {
    expect(androidFitProps('android', 1.3)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 });
    expect(androidFitProps('android', 1)).toBeNull();
    expect(androidFitProps('ios', 1.3)).toBeNull();
  });
  it('is used by the recipe steps and the segment control', () => {
    expect(read('components/food/recipe-steps.tsx')).toContain('androidFitProps(Platform.OS, fontScale)');
    expect(read('components/progress/parts.tsx')).toContain('androidFitProps(Platform.OS, fontScale)');
  });
});

describe('You tiles at Android large text', () => {
  it('gives the line under the number a third line, Android only', () => {
    expect(androidSubLines('android', 1.3)).toBe(3);
    expect(androidSubLines('android', 1)).toBe(2);
    expect(androidSubLines('ios', 1.3)).toBe(2);
    expect(read('app/(app)/(tabs)/progress.tsx')).toContain('androidSubLines(Platform.OS,');
  });
});
