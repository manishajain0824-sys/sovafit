import { describe, expect, it, vi } from 'vitest';
import { SAVED_CARD_PX, SAVED_STORY_PX, SAVE_MESSAGES, captureOptions, captureSize, saveCard, saveDeniedTitle, saveMessages, type SaveImageDeps } from './save-image-logic';

function deps(over: Partial<SaveImageDeps> = {}): SaveImageDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    requestAddPermission: vi.fn(() => {
      calls.push('permission');
      return Promise.resolve(true);
    }),
    capture: vi.fn((fallback: boolean) => {
      calls.push(fallback ? 'capture-fallback' : 'capture');
      return Promise.resolve('file:///tmp/card.png');
    }),
    addToLibrary: vi.fn((uri: string) => {
      calls.push(`save ${uri}`);
      return Promise.resolve();
    }),
    report: vi.fn(),
    ...over,
  };
}

describe('saveCard', () => {
  it('asks for permission, draws the card and adds that file to Photos', async () => {
    const d = deps();
    expect(await saveCard(d)).toBe('saved');
    expect(d.calls).toEqual(['permission', 'capture', 'save file:///tmp/card.png']);
    expect(d.report).not.toHaveBeenCalled();
  });

  it('stops at a refused permission without drawing or saving', async () => {
    const d = deps({ requestAddPermission: () => Promise.resolve(false) });
    expect(await saveCard(d)).toBe('denied');
    expect(d.capture).not.toHaveBeenCalled();
    expect(d.addToLibrary).not.toHaveBeenCalled();
  });

  it('retries a failed capture once with the fallback renderer', async () => {
    const capture = vi.fn((fallback: boolean) =>
      fallback ? Promise.resolve('file:///tmp/fallback.png') : Promise.reject(new Error('drawViewHierarchyInRect was not successful')),
    );
    const d = deps({ capture });
    expect(await saveCard(d)).toBe('saved');
    expect(capture.mock.calls).toEqual([[false], [true]]);
    expect(d.addToLibrary).toHaveBeenCalledWith('file:///tmp/fallback.png');
    expect(d.report).toHaveBeenCalledWith('capture', expect.any(Error));
  });

  it('fails, and reports both errors, when both renderers fail', async () => {
    const d = deps({ capture: () => Promise.reject(new Error('no view')) });
    expect(await saveCard(d)).toBe('failed');
    expect(d.addToLibrary).not.toHaveBeenCalled();
    expect(d.report).toHaveBeenCalledTimes(2);
  });

  it('reports a library error instead of swallowing it', async () => {
    const err = new Error('Method saveToLibraryAsync imported from "expo-media-library" is deprecated.');
    const d = deps({ addToLibrary: () => Promise.reject(err) });
    expect(await saveCard(d)).toBe('failed');
    expect(d.report).toHaveBeenCalledWith('save', err);
  });

  it('treats a crash while asking for permission as a failure, not a refusal', async () => {
    const d = deps({ requestAddPermission: () => Promise.reject(new Error('missing plist key')) });
    expect(await saveCard(d)).toBe('failed');
    expect(d.report).toHaveBeenCalledWith('permission', expect.any(Error));
  });

  it('confirms with the toast text the product owner asked for', () => {
    expect(SAVE_MESSAGES.saved).toBe('Saved to Photos');
    expect(SAVE_MESSAGES.denied).toMatch(/Settings/);
  });

  it('says Photos only on iOS; Android names its Gallery and never Photos or "Add Photos Only"', () => {
    expect(saveMessages('ios')).toBe(SAVE_MESSAGES);
    expect(saveMessages('android').saved).toBe('Saved to Gallery');
    expect(saveMessages('android').denied).toMatch(/Settings/);
    expect(JSON.stringify(saveMessages('android'))).not.toMatch(/to Photos|Add Photos Only|iPhone/);
    expect(saveDeniedTitle('ios')).toBe('Allow saving to Photos');
    expect(saveDeniedTitle('android')).not.toMatch(/Photos/);
  });
});

describe('save-image wiring', () => {
  it('never uses the media-library functions that throw at runtime in version 58', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./save-image.ts', import.meta.url), 'utf8');
    const code = src.replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/saveToLibraryAsync|createAssetAsync|import \* as MediaLibrary/);
    expect(code).toMatch(/Asset\.create\(/);
  });
});

describe('captureOptions: the summary picture keeps its own size', () => {
  it('a sticker card is pinned to 1080 × 1350', () => {
    expect(captureOptions('card', false, 'ios', 3)).toEqual({ format: 'png', quality: 1, result: 'tmpfile', useRenderInContext: false, width: 360, height: 450 });
  });
  it('the summary picture is as tall as its rows: no width or height given', () => {
    for (const os of ['ios', 'android']) {
      expect(captureOptions('own', true, os, 3)).toEqual({ format: 'png', quality: 1, result: 'tmpfile', useRenderInContext: true });
    }
  });
});

describe('captureSize: every saved card is 1080 × 1350 pixels', () => {
  // react-native-view-shot 6.1: iOS reads width/height as points (drawn at the screen scale), Android as pixels.
  it('iOS: points, so points × the screen scale = 1080 × 1350', () => {
    for (const ratio of [1, 2, 3, 2.625]) {
      const size = captureSize('ios', ratio);
      expect(size.width * ratio).toBeCloseTo(SAVED_CARD_PX.width, 9);
      expect(size.height * ratio).toBeCloseTo(SAVED_CARD_PX.height, 9);
    }
    expect(captureSize('ios', 3)).toEqual({ width: 360, height: 450 });
    expect(captureSize('ios', 2)).toEqual({ width: 540, height: 675 });
  });
  it('Android: pixels as they are', () => {
    expect(captureSize('android', 2.625)).toEqual({ width: 1080, height: 1350 });
  });
  it('keeps 4:5', () => {
    const s = captureSize('ios', 3);
    expect(s.width / s.height).toBeCloseTo(0.8, 9);
  });
});

describe('the year recap saves story-sized pictures', () => {
  it('1080 × 1920 pixels (9:16) on every phone', () => {
    expect(SAVED_STORY_PX).toEqual({ width: 1080, height: 1920 });
    expect(captureOptions('story', false, 'ios', 3)).toEqual({ format: 'png', quality: 1, result: 'tmpfile', useRenderInContext: false, width: 360, height: 640 });
    expect(captureOptions('story', true, 'android', 2.625)).toMatchObject({ width: 1080, height: 1920 });
  });
});
