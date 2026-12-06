import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));

const { SWAP_WITHOUT_START_EVERYONE, swapWithoutStartOn, swapPickStarts } = await import('./swap-without-start-flag');

describe('swap without start switch', () => {
  it('ships to every client (SWAP_WITHOUT_START_EVERYONE is on, 3 Dec 2026)', () => {
    expect(SWAP_WITHOUT_START_EVERYONE).toBe(true);
  });
  it('every client gets it now, internal or not', () => {
    expect(swapWithoutStartOn({ everyone: SWAP_WITHOUT_START_EVERYONE, internal: true })).toBe(true);
    expect(swapWithoutStartOn({ everyone: SWAP_WITHOUT_START_EVERYONE, internal: false })).toBe(true);
  });
  it('switched off again: only internal accounts get it; every other client keeps the old swap', () => {
    expect(swapWithoutStartOn({ everyone: false, internal: true })).toBe(true);
    expect(swapWithoutStartOn({ everyone: false, internal: false })).toBe(false);
  });
  it('rolled out to everyone: every client gets it, internal or not', () => {
    expect(swapWithoutStartOn({ everyone: true, internal: false })).toBe(true);
    expect(swapWithoutStartOn({ everyone: true, internal: true })).toBe(true);
  });
});

describe('what a pick in the Swap sheet does', () => {
  it('switch off: a pick for a planned workout starts it at once (as before)', () => {
    expect(swapPickStarts({ withoutStart: false, swappingPlanned: true })).toBe(true);
  });
  it('switch on: a pick for a planned workout only changes the card (nothing starts)', () => {
    expect(swapPickStarts({ withoutStart: true, swappingPlanned: true })).toBe(false);
  });
  it('no planned workout (Log a workout): a pick always starts at once', () => {
    expect(swapPickStarts({ withoutStart: true, swappingPlanned: false })).toBe(true);
    expect(swapPickStarts({ withoutStart: false, swappingPlanned: false })).toBe(true);
  });
});
