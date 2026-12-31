import { afterEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ os: 'ios' }));
vi.mock('react-native', () => ({ Platform: { get OS() { return phone.os; } } }));

const ink = async (os: string) => {
  phone.os = os;
  vi.resetModules();
  return (await import('./unseen-ink')).unseenInk;
};

describe('unseenInk', () => {
  afterEach(() => {
    phone.os = 'ios';
  });

  it('iPhone: transparent', async () => {
    expect(await ink('ios')).toBe('transparent');
  });

  it('Android: not "transparent" (colour 0 is painted as the words are), but too faint to see', async () => {
    expect(await ink('android')).toBe('#00000001');
  });
});
