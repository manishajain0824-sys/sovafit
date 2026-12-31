import { describe, expect, it } from 'vitest';
import { loadGroupDetail } from './group-data';

const G = 'g1';
/** A fake database: one group, three people in it (an admin among them), two clients in the workspace. */
function db() {
  const table = (name: string) => {
    const rows: Record<string, unknown> = {
      group_chats: { id: G, name: 'Crew', archived_at: null, icon_path: null },
      workspace_members: [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }],
      profiles: [{ id: 'a', full_name: 'Ana' }, { id: 'b', full_name: 'Ben' }, { id: 'c', full_name: 'Cy' }],
      group_messages: [],
    };
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'is', 'not', 'order', 'limit', 'or', 'gt', 'lt']) chain[m] = () => chain;
    chain.maybeSingle = () => Promise.resolve({ data: rows[name], error: null });
    chain.then = (res: (v: unknown) => void) => res({ data: rows[name] ?? [], error: null });
    return chain;
  };
  return {
    from: table,
    rpc: () => Promise.resolve({ data: [
      { user_id: 'a', role: 'client', display_name: 'Ana', avatar_path: null },
      { user_id: 'b', role: 'admin', display_name: 'Ben', avatar_path: null },
      { user_id: 'k', role: 'coach', display_name: 'Coach', avatar_path: null },
    ], error: null }),
  } as never;
}

describe('loadGroupDetail with admins', () => {
  it('keeps an admin among the members, tagged, and does not offer them to add again', async () => {
    const d = await loadGroupDetail(db(), 'w', G);
    expect(d?.members).toEqual([{ id: 'a', name: 'Ana', admin: false }, { id: 'b', name: 'Ben', admin: true }]);
    expect(d?.others.map((o) => o.id)).toEqual(['c']);
  });
});
