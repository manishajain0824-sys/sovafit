import { describe, expect, it, vi } from 'vitest';
import { REACTIONS, deleteAskLine, whoReactedList } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives are plain tags.
vi.mock('react-native', () => ({
  Animated: { View: 'Animated.View' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: unknown) => s, absoluteFill: { fill: true } },
  Text: 'Text',
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('@/theme/theme', () => ({ palette: { scrim: 'scrim' }, pressedOpacity: 0.75, radius: {}, space: {}, white: 'white' }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'serif' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), scheme: 'light' }) }));
vi.mock('@/components/ui/menu-sheet', () => ({ MenuIcon: 'MenuIcon' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui/accent-edge', () => ({ KitAccentEdge: 'KitAccentEdge' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' }));
vi.mock('@/components/ui/painter-community', () => ({ floatingTrayStyle: () => ({}) }));
vi.mock('@/components/ui/painter-coach', () => ({ reactionPillStyle: (mine: boolean) => ({ face: { ring: mine } }), bigButtonStyle: () => ({ face: {}, label: {} }) }));
vi.mock('@/components/ui/painter-sheet', () => ({
  grabBar: () => ({}),
  sheetDivider: () => 'line',
  sheetHeading: () => ({}),
  sheetIconColor: (_s: string, red: boolean) => (red ? 'red' : 'ink'),
  sheetLabel: (_s: string, red: boolean) => ({ red }),
  sheetNote: () => ({}),
  sheetSurface: () => ({}),
}));
vi.mock('./hold-list', () => ({ ListDim: 'ListDim' }));
const motion = vi.hoisted(() => ({ closing: false }));
vi.mock('./hold-motion', () => ({ holdProgress: 'progress', useHeldMotion: () => ({ rootRef: null, bubbleRef: null, closing: motion.closing, bubble: {}, tray: {}, menu: {} }) }));
// The real labels (the `@/` alias is not resolved here).
vi.mock('@/lib/reaction-bubble-logic', async () => await import('../../lib/reaction-bubble-logic'));

const { ActionMenu, HeldMessage, HoldScrim, ReactionTray } = await import('./hold-menu');
const { DeleteAsk, WhoReactedSheet } = await import('./chat-action-sheets');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') walk((el.type as (p: unknown) => unknown)(el.props), out);
    else {
      out.push(el);
      walk(el.props.children, out);
    }
  }
  return out;
};
const words = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => [e.props.children].flat(3).filter((c) => typeof c === 'string').join(''));
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id);
const press = (el: El | undefined) => (el?.props.onPress as (() => void) | undefined)?.();

describe('the row of six reactions (picture hold-1)', () => {
  it('shows the six in the fixed order, each one a button that keeps its size at any text size', () => {
    const pick = vi.fn();
    const els = walk(ReactionTray({ mine: null, onPick: pick }));
    expect(words(els)).toEqual(REACTIONS.map((r) => r.emoji));
    expect(els.filter((e) => e.type === 'Text').every((e) => e.props.maxFontSizeMultiplier === 1)).toBe(true);
    press(byId(els, 'tray-fire'));
    expect(pick).toHaveBeenCalledWith('fire');
    expect(byId(els, 'tray-fire')?.props.accessibilityLabel).toBe('React with fire');
  });

  it('marks my own reaction, and says a tap takes it off', () => {
    const els = walk(ReactionTray({ mine: 'heart', onPick: () => undefined }));
    const mine = byId(els, 'tray-heart');
    expect(mine?.props.accessibilityState).toEqual({ selected: true });
    expect(mine?.props.accessibilityLabel).toBe('Remove your heart reaction');
    expect(byId(els, 'tray-fire')?.props.accessibilityState).toEqual({ selected: false });
  });
});

describe('the actions under the held message (picture hold-1)', () => {
  it('one row each, in the order given, delete and block in red', () => {
    const run = { copy: vi.fn(), edit: vi.fn(), delete: vi.fn() };
    const els = walk(
      ActionMenu({
        actions: [
          { item: 'copy', label: 'Copy', onPress: run.copy },
          { item: 'edit', label: 'Edit', onPress: run.edit },
          { item: 'delete', label: 'Delete message', onPress: run.delete },
        ],
      }),
    );
    expect(words(els)).toEqual(['Copy', 'Edit', 'Delete message']);
    expect(els.filter((e) => e.type === 'MenuIcon').map((e) => [e.props.name, e.props.color])).toEqual([['copy', 'ink'], ['pencil', 'ink'], ['bin', 'red']]);
    press(byId(els, 'hold-delete'));
    expect(run.delete).toHaveBeenCalledTimes(1);
    expect(run.copy).not.toHaveBeenCalled();
  });

  it('someone else\'s message: Copy, Report, and Block with their name in red', () => {
    const none = () => undefined;
    const els = walk(ActionMenu({ actions: [{ item: 'copy', label: 'Copy', onPress: none }, { item: 'report', label: 'Report', onPress: none }, { item: 'block', label: 'Block Lena', onPress: none }] }));
    expect(els.filter((e) => e.type === 'MenuIcon').map((e) => [e.props.name, e.props.color])).toEqual([['copy', 'ink'], ['flag', 'ink'], ['block', 'red']]);
    expect(words(els)).toEqual(['Copy', 'Report', 'Block Lena']);
  });

  it('with nothing to offer there is no card (a photo of the coach\'s, in the private chat)', () => {
    expect(ActionMenu({ actions: [] })).toBeNull();
  });
});

describe('the held message and the dimmed screen', () => {
  it('reactions above, the message, actions under it; the list dims behind; VoiceOver stays inside and can escape', () => {
    const close = vi.fn();
    const els = walk(HeldMessage({ mine: true, tray: 'TRAY', menu: 'MENU', children: 'BUBBLE', onClose: close, onLayout: () => undefined, ref: null }));
    expect(els[1]?.type).toBe('ListDim');
    const held = byId(els, 'held-message');
    const parts = walk(held?.props.children).flatMap((e) => (typeof e.props.children === 'string' ? [e.props.children] : []));
    expect(parts).toEqual(['TRAY', 'BUBBLE', 'MENU']);
    expect(held?.props.accessibilityViewIsModal).toBe(true);
    (held?.props.onAccessibilityEscape as () => void)();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('while the menu closes, the row can\'t be touched or read out', () => {
    motion.closing = true;
    const els = walk(HeldMessage({ mine: true, tray: 'TRAY', menu: 'MENU', children: 'BUBBLE', onClose: () => undefined, onLayout: () => undefined, ref: null }));
    motion.closing = false;
    const held = byId(els, 'held-message');
    expect(held?.props.pointerEvents).toBe('none');
    expect(held?.props.accessibilityElementsHidden).toBe(true);
  });

  it('the header\'s layer covers the status bar and both sides, and is the one "Close menu" button', () => {
    const close = vi.fn();
    const els = walk(HoldScrim({ edge: 'top', onClose: close }));
    expect(els.filter((e) => e.type === 'Pressable')).toHaveLength(3);
    const top = byId(els, 'hold-scrim-top');
    expect(top?.props.accessibilityLabel).toBe('Close menu');
    expect(top?.props.accessible).toBe(true);
    expect(top?.props.style).toEqual(expect.arrayContaining([{ top: -59 }]));
    els.filter((e) => e.type === 'Pressable').forEach(press);
    expect(close).toHaveBeenCalledTimes(3);
  });

  it('the write box\'s layer reaches the screen\'s lower edge, closes on a tap, and is not read out a second time', () => {
    const close = vi.fn();
    const els = walk(HoldScrim({ edge: 'bottom', onClose: close }));
    expect(els.filter((e) => e.type === 'Pressable')).toHaveLength(1);
    const bottom = byId(els, 'hold-scrim-bottom');
    expect(bottom?.props.style).toEqual(expect.arrayContaining([{ bottom: -34 }]));
    expect([bottom?.props.accessible, bottom?.props.accessibilityElementsHidden]).toEqual([false, true]);
    press(bottom);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('who reacted (picture react-1)', () => {
  const rows = [
    { userId: 'c', reaction: 'fire' as const, updatedAt: '2026-12-26T10:00:00Z', name: 'Coach Mara' },
    { userId: 'me', reaction: 'heart' as const, updatedAt: '2026-12-26T10:01:00Z', name: 'Asha Rao' },
  ];
  const who = { nameOf: (id: string) => rows.find((r) => r.userId === id)?.name ?? '', isCoach: (id: string) => id === 'c', canTakeOff: true };

  it('I come first as "You", and only my row is a button: it takes my reaction off', () => {
    const off = vi.fn();
    const els = walk(WhoReactedSheet({ list: whoReactedList(rows, 'me', who), onTakeOff: off, onClose: () => undefined }));
    expect(words(els)).toEqual(['2 reactions', 'AR', 'You', 'Tap to take it off', '❤️', 'CM', 'Coach Mara', 'Coach', '🔥']);
    expect(els.filter((e) => e.type === 'Pressable')).toHaveLength(1);
    press(byId(els, 'who-reacted-mine'));
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('in an archived group my row is not a button and has no "tap" line (rule C)', () => {
    const els = walk(WhoReactedSheet({ list: whoReactedList(rows, 'me', { ...who, canTakeOff: false }), onTakeOff: () => undefined, onClose: () => undefined }));
    expect(byId(els, 'who-reacted-mine')).toBeUndefined();
    expect(words(els)).not.toContain('Tap to take it off');
  });

  it('closed with no list', () => {
    const els = walk(WhoReactedSheet({ list: null, onTakeOff: () => undefined, onClose: () => undefined }));
    expect(els[0]?.props.visible).toBe(false);
  });
});

describe('"Delete this message?" (pictures delete-1, private-1)', () => {
  it('the title, the line for this chat, the red button on top, then Cancel', () => {
    const yes = vi.fn();
    const no = vi.fn();
    const els = walk(DeleteAsk({ line: deleteAskLine('group'), busy: false, onDelete: yes, onClose: no }));
    expect(els[0]?.props.visible).toBe(true);
    expect(words(els)).toEqual(['Delete this message?', 'It will be deleted for everyone in the group.', 'Delete message', 'Cancel']);
    press(byId(els, 'delete-ask-yes'));
    press(byId(els, 'delete-ask-cancel'));
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([1, 1]);
    expect(words(walk(DeleteAsk({ line: deleteAskLine('private'), busy: false, onDelete: yes, onClose: no })))).toContain('It will be deleted for you and your coach.');
  });

  it('while the delete is on its way neither button nor a tap outside does anything', () => {
    const els = walk(DeleteAsk({ line: deleteAskLine('group'), busy: true, onDelete: () => undefined, onClose: () => undefined }));
    expect(byId(els, 'delete-ask-yes')?.props.disabled).toBe(true);
    expect(byId(els, 'delete-ask-cancel')?.props.disabled).toBe(true);
    expect(els.filter((e) => e.type === 'Pressable')[0]?.props.onPress).toBeUndefined();
  });

  it('Android back closes the question, but not while the delete is on its way', () => {
    const no = vi.fn();
    const back = (busy: boolean) => (walk(DeleteAsk({ line: deleteAskLine('group'), busy, onDelete: () => undefined, onClose: no }))[0]?.props.onRequestClose as () => void)();
    back(true);
    expect(no).not.toHaveBeenCalled();
    back(false);
    expect(no).toHaveBeenCalledTimes(1);
  });

  it('closed with no line', () => {
    expect(walk(DeleteAsk({ line: null, busy: false, onDelete: () => undefined, onClose: () => undefined }))[0]?.props.visible).toBe(false);
  });
});
