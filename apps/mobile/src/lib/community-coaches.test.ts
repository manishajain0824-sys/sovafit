import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));

type Answer = { data: unknown; error: unknown };
const { calls, answer } = vi.hoisted(() => {
  const current: Answer = { data: null, error: null };
  return { calls: [] as unknown[][], answer: { current } };
});
vi.mock('./outbox-files', () => ({ photoUri: (v: string) => v }));
vi.mock('./realtime', () => ({ subscribeChanges: () => undefined }));
vi.mock('./supabase', () => {
  const chain = (table: string) => {
    calls.push(['from', table]);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq']) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.maybeSingle = () => Promise.resolve(answer.current);
    return q;
  };
  return {
    supabase: {
      from: chain,
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
    },
  };
});

import { myCommunityWithCoaches } from './community-api';

beforeEach(() => {
  calls.length = 0;
});

describe('myCommunityWithCoaches: the community and its coaches in one request (build 18)', () => {
  it('asks once, with the coaches embedded', async () => {
    answer.current = {
      data: { id: 'c1', workspace_id: 'ws1', name: 'Community', community_members: [{ user_id: 'k1', role: 'coach' }, { user_id: 'x', role: 'member' }, { role: 'coach' }] },
      error: null,
    };
    await expect(myCommunityWithCoaches('ws1')).resolves.toEqual({
      community: { id: 'c1', workspaceId: 'ws1', name: 'Community' },
      coaches: new Set(['k1']),
    });
    expect(calls.filter((c) => c[0] === 'from')).toEqual([['from', 'communities']]);
    expect(calls).toContainEqual(['select', 'id, workspace_id, name, community_members(user_id, role)']);
    expect(calls).toContainEqual(['eq', 'community_members.role', 'coach']);
    expect(calls).toContainEqual(['eq', 'workspace_id', 'ws1']);
  });

  it('none: null; a refusal throws (the provider keeps what it has, offline)', async () => {
    answer.current = { data: null, error: null };
    await expect(myCommunityWithCoaches('ws1')).resolves.toBeNull();
    answer.current = { data: null, error: { message: 'Network request failed' } };
    await expect(myCommunityWithCoaches('ws1')).rejects.toThrow();
  });

  it('no coach rows (or an odd shape) is an empty set, never a crash', async () => {
    answer.current = { data: { id: 'c1', workspace_id: 'ws1', name: 'C', community_members: null }, error: null };
    await expect(myCommunityWithCoaches('ws1')).resolves.toMatchObject({ coaches: new Set() });
  });
});
