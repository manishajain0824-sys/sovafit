import { beforeEach, describe, expect, it, vi } from 'vitest';

type Native = { languages: (asked: string[]) => string[]; read: (uri: string, languages: string[]) => Promise<string> };
const state: { os: string; native: Native | null; asked: string[] } = { os: 'ios', native: null, asked: [] };
vi.mock('react-native', () => ({ Platform: { get OS() { return state.os; } } }));
vi.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => {
    state.asked.push(name);
    return state.native;
  },
}));

async function load() {
  vi.resetModules();
  return (await import('./label-reader-native')).labelReader;
}
const reading = JSON.stringify({ passes: [{ px: 0, lines: [{ t: 'Fat 13', q: [[0, 0], [9, 0], [9, 9], [0, 9]], w: [] }] }] });

beforeEach(() => {
  state.os = 'ios';
  state.native = null;
  state.asked = [];
});

describe('labelReader', () => {
  it('on a build without the module: not available, no languages, and reading says so', async () => {
    const r = await load();
    expect(state.asked).toEqual(['LabelReader']);
    expect(r.available).toBe(false);
    expect(r.languages(['en-US'])).toEqual([]);
    await expect(r.read('file:///tmp/a.jpg', ['en-US'])).rejects.toThrow('label_reader_missing');
  });

  it('Android has no reader yet (the module is never asked for)', async () => {
    state.os = 'android';
    state.native = { languages: () => ['en-US'], read: () => Promise.resolve(reading) };
    const r = await load();
    expect(state.asked).toEqual([]);
    expect(r.available).toBe(false);
  });

  it('reads a photo into passes with the languages this phone knows', async () => {
    const read = vi.fn(() => Promise.resolve(reading));
    state.native = { languages: (asked) => asked.filter((l) => l !== 'hi-IN'), read };
    const r = await load();
    expect(r.available).toBe(true);
    expect(r.languages(['en-US', 'hi-IN'])).toEqual(['en-US']);
    const passes = await r.read('file:///cache/label.jpg', ['en-US', 'hi-IN']);
    expect(read).toHaveBeenCalledWith('file:///cache/label.jpg', ['en-US']);
    expect(passes).toHaveLength(1);
    expect(passes[0].lines[0].t).toBe('Fat 13');
  });

  it('never throws from languages, and asks for nothing when the phone knows none of them', async () => {
    const read = vi.fn(() => Promise.resolve(reading));
    state.native = {
      languages: () => {
        throw new Error('boom');
      },
      read,
    };
    const r = await load();
    expect(r.languages(['tr-TR'])).toEqual([]);
    await expect(r.read('file:///cache/label.jpg', ['tr-TR'])).rejects.toThrow('label_language_unknown');
    expect(read).not.toHaveBeenCalled();
  });

  it('only reads a file inside the app (never a photo-library or web address)', async () => {
    const read = vi.fn(() => Promise.resolve(reading));
    state.native = { languages: (a) => a, read };
    const r = await load();
    for (const uri of ['content://media/1', 'https://example.com/a.jpg', 'ph://ABC', '/var/a.jpg', '']) {
      await expect(r.read(uri, ['en-US'])).rejects.toThrow('label_not_a_file');
    }
    expect(read).not.toHaveBeenCalled();
  });
});
