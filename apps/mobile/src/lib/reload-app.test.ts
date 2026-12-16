import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-updates', () => ({ reloadAsync: vi.fn() }));
vi.mock('react-native', () => ({ DevSettings: { reload: vi.fn() } }));

const { reloadOntoSettings } = await import('./reload-app');

describe('restarting onto Settings (Android Appearance change)', () => {
  it('marks Settings to reopen before the restart and keeps the mark when it restarts', async () => {
    const order: string[] = [];
    const ok = await reloadOntoSettings(
      { mark: () => order.push('mark'), clear: () => order.push('clear') },
      () => (order.push('reload'), Promise.resolve(true)),
    );
    expect(ok).toBe(true);
    expect(order).toEqual(['mark', 'reload']);
  });
  it('clears the mark when the restart fails (a build without updates), so a later start doesn’t open Settings', async () => {
    const order: string[] = [];
    const ok = await reloadOntoSettings(
      { mark: () => order.push('mark'), clear: () => order.push('clear') },
      () => (order.push('reload'), Promise.resolve(false)),
    );
    expect(ok).toBe(false);
    expect(order).toEqual(['mark', 'reload', 'clear']);
  });
});
