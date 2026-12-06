import { describe, expect, it, vi } from 'vitest';

vi.mock('../messages/use-realtime', () => ({ useBrowserSupabase: vi.fn(), useChanges: vi.fn(), useOnWake: vi.fn() }));
vi.mock('@/lib/page-refresh', () => ({ usePageRefresh: vi.fn() }));
vi.mock('@/lib/coach-notifications', () => ({ loadNotificationCount: vi.fn() }));

const { marksAreStale } = await import('./use-coach-notifications');

// The Clients list's "New value" marks follow the bell: lines read → the list reads its data again, no reload.
describe('marksAreStale', () => {
  it('Mark all read (or a line opened, or another tab): the count goes down while marks show', () => {
    expect(marksAreStale(2, 0, true)).toBe(true);
    expect(marksAreStale(3, 2, true)).toBe(true);
  });
  it('nothing to clear: no marks on the page, or the count stayed or went up', () => {
    expect(marksAreStale(2, 0, false)).toBe(false);
    expect(marksAreStale(2, 2, true)).toBe(false);
    expect(marksAreStale(1, 2, true)).toBe(false);
  });
  it('first look: only marks with nothing unread are stale (Back to a cached page after reading)', () => {
    expect(marksAreStale(null, 0, true)).toBe(true);
    expect(marksAreStale(null, 1, true)).toBe(false);
    expect(marksAreStale(null, 0, false)).toBe(false);
  });
});
