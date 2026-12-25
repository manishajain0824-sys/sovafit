// Grey loading shapes for Community, Chats and the coach chat (MJ 24 Dec, pic-4): shapes, never a spinner.
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, View: 'View' }));
vi.mock('@/theme/theme', () => ({ space: { 2: 8, 3: 12, 4: 16 } }));
vi.mock('./card', () => ({ Card: 'Card' }));
vi.mock('./divider', () => ({ Divider: 'Divider' }));
vi.mock('./skeleton', () => ({ Skeleton: 'Skeleton' }));

const { ChatListShapes, ChatThreadShapes, CommunityFeedShapes } = await import('./loading-shapes');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const count = (els: El[], type: string) => els.filter((e) => e.type === type).length;

describe('loading shapes', () => {
  it('Community: grey shapes in a post card, one "Loading posts" label, no spinner', () => {
    const all = walk(CommunityFeedShapes({}));
    expect(all[0]?.props.accessibilityLabel).toBe('Loading posts');
    expect(count(all, 'Card')).toBe(1);
    expect(count(all, 'Skeleton')).toBeGreaterThanOrEqual(6);
    expect(count(all, 'ActivityIndicator')).toBe(0);
  });

  it('Chats: three rows of shapes with dividers between, labelled "Loading chats"', () => {
    const all = walk(ChatListShapes());
    expect(all[0]?.props.accessibilityLabel).toBe('Loading chats');
    expect(count(all, 'Divider')).toBe(2);
    expect(count(all, 'Skeleton')).toBe(12);
  });

  it('Coach chat: four bubbles, labelled "Loading messages"', () => {
    const all = walk(ChatThreadShapes());
    expect(all[0]?.props.accessibilityLabel).toBe('Loading messages');
    expect(count(all, 'Skeleton')).toBe(4);
  });
});
