// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const setGroupAdmin = vi.fn(() => Promise.resolve({ ok: true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('./group-actions', () => ({ setGroupAdmin: (...a: unknown[]) => setGroupAdmin(...(a as [])), addMembers: vi.fn(), archiveGroup: vi.fn(), removeMember: vi.fn(), renameGroup: vi.fn(), setGroupIcon: vi.fn() }));
vi.mock('./use-realtime', () => ({ useBrowserSupabase: () => ({}) }));
vi.mock('./client-picker', () => ({ ClientPicker: () => null }));
vi.mock('./group-icon', () => ({ GroupIcon: () => null }));
vi.mock('@/lib/image-resize', () => ({ compressPhoto: vi.fn(), PhotoError: class extends Error {} }));
vi.mock('@/components/ui', () => ({
  AdaptiveDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ErrorText: () => null,
  TextField: () => null,
  Button: ({ children, onClick, disabled }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

import { ManageGroupDialog } from './manage-group-dialog';

const G = '00000000-0000-4000-8000-000000000001';
const group = {
  id: G, workspaceId: 'w', name: 'Crew', archived: false, iconPath: null, others: [], senderNames: {}, rows: [],
  members: [{ id: 'm1', name: 'Marco', admin: false }, { id: 'm2', name: 'Priya', admin: true }],
};
let root: Root;
let host: HTMLElement;
beforeEach(() => { setGroupAdmin.mockClear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); act(() => root.render(<ManageGroupDialog group={group} onClose={() => {}} />)); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const press = async (label: string) => { const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label); expect(b, label).toBeTruthy(); await act(() => { b!.click(); return Promise.resolve(); }); };

describe('group admin in Manage group', () => {
  it('tags the admin and offers the right action per member', () => {
    expect(host.textContent).toContain('Admin');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['Make group admin', 'Remove as admin']));
  });
  it('asks first, with the agreed words, then makes the admin', async () => {
    await press('Make group admin');
    expect(host.textContent).toContain('Make Marco an admin?');
    expect(host.textContent).toContain('Marco will be able to change the group picture and name, and remove messages.');
    expect(setGroupAdmin).not.toHaveBeenCalled();
    await press('Make admin');
    expect(setGroupAdmin).toHaveBeenCalledWith(G, 'm1', true);
  });
  it('Cancel changes nothing; removing an admin asks too', async () => {
    await press('Make group admin');
    await press('Cancel');
    expect(setGroupAdmin).not.toHaveBeenCalled();
    await press('Remove as admin');
    expect(host.textContent).toContain('Remove Priya as admin?');
    expect(host.textContent).toContain('Priya stays in the group.');
    await press('Remove as admin');
    expect(setGroupAdmin).toHaveBeenCalledWith(G, 'm2', false);
  });
});
