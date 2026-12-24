import { describe, expect, it, vi } from 'vitest';
import type { ReactionRow as Row } from '@caltracker/shared';
import { reactionChips } from '../../lib/reaction-chips';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ palette: { fill: '#fill' }, pressedOpacity: 0.75 }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/comment-colors', () => ({ commentColors: () => ({ mine: '#mine', mineEdge: '#edge', accent: '#accent' }) }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), radius: { pill: 999 }, space: { 2: 8, 3: 12 }, scheme: 'light' }) }));

const { ReactionChipRow: ReactionRow } = await import('./reaction-row');

type Style = Record<string, unknown>;
type El = {
  type: unknown;
  props: {
    testID?: string;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean };
    onPress?: () => void;
    onLongPress?: () => void;
    style?: Style | Style[] | ((s: { pressed: boolean }) => Style[]);
    children?: unknown;
  };
};
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const flat = (s: unknown): Style => (Array.isArray(s) ? s.reduce<Style>((acc, x) => ({ ...acc, ...flat(x) }), {}) : s && typeof s === 'object' ? (s as Style) : {});
const styleOf = (e: El, pressed = false) => flat(typeof e.props.style === 'function' ? e.props.style({ pressed }) : e.props.style);

const row = (userId: string, reaction: Row['reaction']): Row => ({ userId, reaction, createdAt: '2026-11-20T10:00:00Z', name: userId });

describe('ReactionRow', () => {
  const tree = (rows: Row[], props: Partial<Parameters<typeof ReactionRow>[0]> = {}) =>
    walk(ReactionRow({ chips: reactionChips(rows, 'me'), onToggle: () => undefined, onWho: () => undefined, add: 'ADD', commentCount: 0, onOpenComments: () => undefined, ...props }));
  const chips = (els: El[]) => els.filter((e) => String(e.props.testID ?? '').endsWith('-toggle'));

  it('with no reactions shows only "+" and Comment', () => {
    const els = tree([]);
    expect(chips(els)).toHaveLength(0);
    expect(els.find((e) => e.props.testID === 'comments-button')?.props.accessibilityLabel).toBe('Comment. Opens the post.');
  });

  it('shows a chip per emoji, ordered by count, with a VoiceOver label', () => {
    const els = chips(tree([row('a', 'heart'), row('me', 'fire'), row('b', 'fire')]));
    expect(els.map((e) => e.props.testID)).toEqual(['reaction-fire-toggle', 'reaction-heart-toggle']);
    expect(els.map((e) => e.props.accessibilityLabel)).toEqual(['fire, 2, you reacted', 'heart, 1']);
    expect(els.every((e) => e.props.accessibilityRole === 'button')).toBe(true);
  });

  it('fills and outlines only my chips, with theme colours', () => {
    const [mine, other] = chips(tree([row('me', 'fire'), row('a', 'fire'), row('a', 'heart')]));
    expect(styleOf(mine)).toMatchObject({ backgroundColor: '#mine', borderColor: '#edge' });
    expect(mine.props.accessibilityState?.selected).toBe(true);
    expect(styleOf(other).backgroundColor).toBe('#fill');
    expect(other.props.accessibilityState?.selected).toBe(false);
  });

  it('keeps every chip at 44 pt or more and dims it while pressed', () => {
    const [c] = chips(tree([row('a', 'fire')]));
    expect(styleOf(c).minHeight).toBe(44);
    expect(styleOf(c, true).opacity).toBe(0.75);
    expect(styleOf(c).opacity).toBeUndefined();
  });

  it('toggles on tap and lists who on press and hold', () => {
    const onToggle = vi.fn();
    const onWho = vi.fn();
    const [c] = chips(tree([row('a', 'fire')], { onToggle, onWho }));
    c.props.onPress?.();
    c.props.onLongPress?.();
    expect(onToggle).toHaveBeenCalledWith('fire');
    expect(onWho).toHaveBeenCalledWith('fire');
  });

  it('puts Comment on the right, with the count once there are comments', () => {
    const open = vi.fn();
    const c = tree([row('a', 'fire')], { commentCount: 3, onOpenComments: open }).find((e) => e.props.testID === 'comments-button')!;
    expect(styleOf(c).marginLeft).toBe('auto');
    expect(c.props.accessibilityLabel).toBe('3 comments. Opens the post.');
    c.props.onPress?.();
    expect(open).toHaveBeenCalled();
  });

  it('says it goes to the write box on the opened post, which is already open', () => {
    const c = tree([], { commentCount: 3, toWriteBox: true }).find((e) => e.props.testID === 'comments-button')!;
    expect(c.props.accessibilityLabel).toBe('3 comments. Write a comment.');
  });

  it('leaves the Comment chip out on the post page', () => {
    expect(tree([], { commentCount: undefined }).find((e) => e.props.testID === 'comments-button')).toBeUndefined();
  });

  it('wraps onto a second line', () => {
    expect(styleOf(tree([])[0])).toMatchObject({ flexWrap: 'wrap' });
  });
});
