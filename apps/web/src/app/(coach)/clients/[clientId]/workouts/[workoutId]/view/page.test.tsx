import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ done: null as { id: string } | null, client: true, loaded: true }));
class Redirect extends Error {}
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND'); },
  redirect: (to: string) => { throw Object.assign(new Redirect(to), { to }); },
}));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws', unitPrefs: { weight: 'lb', distance: 'mi' } }) }));
vi.mock('@/lib/page-data', () => ({
  getClient: () => Promise.resolve(h.client ? { id: 'c1', name: 'Ana', removedAt: null } : null),
  getWorkoutDoc: () => Promise.resolve(h.loaded ? { clientId: 'c1', scheduledOn: '2026-12-11', doc: { id: 'w1', name: 'Upper', notes: null, sections: [], blocks: [] } } : null),
}));
vi.mock('@/lib/page-titles', () => ({ clientWorkoutPageTitle: () => Promise.resolve({}) }));
vi.mock('@/lib/supabase/server', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: h.done, error: null });
  return { createServerSupabase: () => Promise.resolve({ from: () => q }) };
});
import ViewClientWorkoutPage from './page';

const params = Promise.resolve({ clientId: 'c1', workoutId: 'w1' });

describe('ViewClientWorkoutPage', () => {
  beforeEach(() => { h.done = null; h.client = true; h.loaded = true; });

  it('redirects a finished workout to its log', async () => {
    h.done = { id: 'log9' };
    await expect(ViewClientWorkoutPage({ params })).rejects.toMatchObject({ to: '/clients/c1/logs/log9' });
  });

  it('is not found for a missing workout or client', async () => {
    h.loaded = false;
    await expect(ViewClientWorkoutPage({ params })).rejects.toThrow('NOT_FOUND');
    h.loaded = true; h.client = false;
    await expect(ViewClientWorkoutPage({ params })).rejects.toThrow('NOT_FOUND');
  });

  it('renders for a workout still to do', async () => {
    await expect(ViewClientWorkoutPage({ params })).resolves.toBeTruthy();
  });
});
