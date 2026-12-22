import { describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';

const calls: string[] = [];
const chain: Record<string, unknown> = {};
for (const m of ['select', 'eq', 'in', 'is', 'order']) chain[m] = (...a: unknown[]) => (calls.push(`${m}:${a.join(',')}`), chain);
chain.then = (res: (v: unknown) => void) => res({ data: [], error: null });
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } }));

const { fetchMealRefs } = await import('./food-items-api');

describe('fetchMealRefs', () => {
  it('lists the day\'s meals in a fixed order (eaten_at, then id) so a retry hits the same meal', async () => {
    await fetchMealRefs('u', 'ws', '2026-12-22' as IsoDate);
    const orders = calls.filter((c) => c.startsWith('order:'));
    expect(orders.slice(0, 2)).toEqual(['order:eaten_at', 'order:id']);
  });
});
