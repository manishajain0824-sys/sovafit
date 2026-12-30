// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./actions', () => ({}));
vi.mock('./group-actions', () => ({}));
vi.mock('./use-realtime', () => ({ useBrowserSupabase: () => ({}) }));
vi.mock('@/components/ui', () => ({ ButtonLink: () => null, ParentLink: () => null }));
const passed: { source?: ThreadSource } = {};
vi.mock('./thread', () => ({
  Thread: ({ source }: { source: ThreadSource }) => {
    passed.source = source;
    return null;
  },
}));

import { Conversation } from './conversation';
import type { ThreadSource } from './thread';

it('names who reacted: you, the client, and anyone else as "Coach", never as the client', () => {
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Conversation conversationId="c1" workspaceId="w1" me="sam" myName="Sam Mercer" clientId="lena" clientName="Lena Fischer" rows={[]} theirReadAt={null} readOnly={false} />));
  const { nameOf, deleteBody } = passed.source!.actions!;
  expect([nameOf('sam'), nameOf('lena'), nameOf('other-coach')]).toEqual(['Sam Mercer', 'Lena Fischer', 'Coach']);
  expect(deleteBody).toBe('It will be deleted for you and Lena.');
  act(() => root.unmount());
});
