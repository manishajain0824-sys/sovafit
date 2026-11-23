import { describe, expect, it } from 'vitest';
import { APPEARANCE_KEY, APPEARANCE_OPTIONS, overrideFor, readAppearance, writeAppearance, type AppearanceStore } from './appearance';

const memory = (init: Record<string, string> = {}): AppearanceStore & { data: Record<string, string> } => {
  const data = { ...init };
  return {
    data,
    getItem: (k) => Promise.resolve(data[k] ?? null),
    setItem: (k, v) => {
      data[k] = v;
      return Promise.resolve();
    },
  };
};

describe('appearance', () => {
  it('defaults the client app to Match my phone', async () => {
    expect(await readAppearance(memory())).toBe('system');
  });
  it('reads a stored choice and ignores junk', async () => {
    expect(await readAppearance(memory({ [APPEARANCE_KEY]: 'dark' }))).toBe('dark');
    expect(await readAppearance(memory({ [APPEARANCE_KEY]: 'neon' }))).toBe('system');
  });
  it('falls back to the default when storage fails', async () => {
    const broken: AppearanceStore = { getItem: () => Promise.reject(new Error('x')), setItem: () => Promise.reject(new Error('x')) };
    expect(await readAppearance(broken)).toBe('system');
    await expect(writeAppearance(broken, 'light')).resolves.toBeUndefined();
  });
  it('round-trips a choice', async () => {
    const s = memory();
    await writeAppearance(s, 'light');
    expect(await readAppearance(s)).toBe('light');
  });
  it('maps Match my phone to the native auto override', () => {
    expect(overrideFor('system')).toBe('auto');
    expect(overrideFor('dark')).toBe('dark');
  });
  it('lists Match my phone first, then Light, then Dark (TH7)', () => {
    expect(APPEARANCE_OPTIONS.map((o) => o.label)).toEqual(['Match my phone', 'Light', 'Dark']);
  });
});
