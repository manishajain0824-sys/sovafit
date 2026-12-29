import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags, and the one piece of state (the
// held message's full height, measured on layout) is set from here.
const measured = vi.hoisted(() => ({ height: 0 }));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: () => [measured.height, () => undefined] }));
vi.mock('react-native', () => ({
  Image: 'Image',
  Linking: { openURL: () => undefined },
  StyleSheet: { create: (s: unknown) => s },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
}));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, radius: {}, space: {} }));
vi.mock('@/theme/pressed', () => ({ withPressed: (s: unknown) => s }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), scheme: 'light' }) }));
vi.mock('@/components/photo/sharp-photo', () => ({ SharpPhoto: 'SharpPhoto', useNaturalSize: () => null }));
vi.mock('@/components/ui/painter-coach', () => ({
  bubbleFill: (mine: boolean) => (mine ? 'mine-fill' : 'their-fill'),
  bubbleStyle: () => ({}),
  litBubbleStyle: () => ({ lit: true }),
  reactionPillStyle: (mine: boolean) => ({ face: { mine }, count: {} }),
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient', Rect: 'Rect', Stop: 'Stop' }));
vi.mock('@/lib/chat-format', () => ({ clockTime: () => '5:32 pm' }));

const { Bubble } = await import('./bubble');

type Props = Parameters<typeof Bubble>[0];
type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    // A small part of the bubble (the pill, a photo) is a component of its own: draw it too.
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

const message = { id: '1', senderId: 'a', body: 'I’ll bring the bands', imagePaths: [] as string[], clientMsgId: 'c1', createdAt: '2026-12-26T17:32:00Z' };
const draw = (over: Partial<Props>) =>
  walk(
    Bubble({
      item: message,
      mine: false,
      seen: false,
      timeZone: 'UTC',
      urls: {},
      onRetry: () => undefined,
      onDelete: () => undefined,
      onOpenPhoto: () => undefined,
      ...over,
    }),
  );
const pill = { emojis: ['💪', '🔥'], countLabel: '3', mine: true, label: '3 reactions: 2 muscle, 1 fire. One is yours' };

describe('Bubble: my message in the private chat (picture private-1 "Edited, seen and with a reaction")', () => {
  it('"Seen" comes first, then the time with "Edited", then the pill at the bubble\'s own side', () => {
    const els = draw({ item: { ...message, editedAt: '2026-12-26T17:40:00Z' }, mine: true, seen: true, pill });
    expect(words(els)).toEqual(['I’ll bring the bands', 'Seen', '5:32 pm · Edited', '💪🔥', '3']);
    expect(byId(els, 'message-seen')).toBeDefined();
  });

  it('a seen message with nothing else: "Seen", then the time', () => {
    expect(words(draw({ mine: true, seen: true }))).toEqual(['I’ll bring the bands', 'Seen', '5:32 pm']);
  });

  it('the coach\'s message: the pill first, then the time', () => {
    expect(words(draw({ pill }))).toEqual(['I’ll bring the bands', '💪🔥', '3', '5:32 pm']);
  });

  it('a message I deleted and the coach had seen: the grey line and the time, without "Seen" (as on the website), no pill, no "Edited"', () => {
    const item = { ...message, body: 'This message was deleted', removed: true, deleted: 'sender' as const, deletedAt: 't', editedAt: 't' };
    const els = draw({ item, mine: true, seen: true, pill });
    expect(words(els)).toEqual(['You deleted this message', '5:32 pm']);
    expect(byId(els, 'message-seen')).toBeUndefined();
  });

  it('a deleted line never says "Seen", on either side', () => {
    const item = { ...message, body: 'This message was deleted', removed: true, deleted: 'sender' as const, deletedAt: 't', editedAt: null };
    expect(words(draw({ item, seen: true }))).toEqual(['This message was deleted', '5:32 pm']);
  });

  it('a message the coach deleted says "This message was deleted", not the stored words twice', () => {
    const item = { ...message, body: 'This message was deleted', removed: true, deleted: 'sender' as const, deletedAt: 't', editedAt: null };
    expect(words(draw({ item }))).toEqual(['This message was deleted', '5:32 pm']);
  });
});

describe('Bubble: edited, deleted and reactions (group chat, display only)', () => {
  it('a plain message shows its words and the time, nothing else', () => {
    const els = draw({});
    expect(words(els)).toEqual(['I’ll bring the bands', '5:32 pm']);
    expect(byId(els, 'message-reactions')).toBeUndefined();
  });

  it('an edited message says so beside the time', () => {
    expect(words(draw({ item: { ...message, editedAt: '2026-12-26T17:40:00Z' }, mine: true }))).toEqual(['I’ll bring the bands', '5:32 pm · Edited']);
  });

  it('a message I deleted: one grey line, no words, no photo, no "Edited", no pill', () => {
    const item = { ...message, body: 'left over', imagePaths: ['w/g/a/1.jpg'], removed: true, deleted: 'sender' as const, deletedAt: 't', editedAt: 't' };
    const els = draw({ item, mine: true, pill });
    expect(words(els)).toEqual(['You deleted this message', '5:32 pm']);
    expect(els.some((e) => e.type === 'SharpPhoto' || e.props.accessibilityLabel === 'Open photo 1')).toBe(false);
    expect(byId(els, 'message-reactions')).toBeUndefined();
  });

  it('a message someone else deleted: the other words, and nothing to hold or tap', () => {
    const item = { ...message, body: '', removed: true, deleted: 'sender' as const, deletedAt: 't' };
    const els = draw({ item, sender: 'Lena', onLongPress: () => undefined });
    expect(words(els)).toEqual(['Lena', 'This message was deleted', '5:32 pm']);
    expect(byId(els, 'message-options')).toBeUndefined();
    expect(els.some((e) => typeof e.props.onLongPress === 'function')).toBe(false);
  });

  it('a coach’s removal keeps today’s words', () => {
    expect(words(draw({ item: { ...message, body: '', removed: true, deleted: 'coach' as const } }))).toContain('Message removed');
    expect(words(draw({ item: { ...message, body: '', removed: true } }))).toContain('Message removed');
  });

  it('draws the pill: the emojis, the number, mine marked, read out, and not a button', () => {
    const els = draw({ pill });
    const el = byId(els, 'message-reactions');
    expect(el?.type).toBe('View');
    expect(el?.props.accessibilityLabel).toBe(pill.label);
    expect(el?.props.onPress).toBeUndefined();
    expect(el?.props.style).toEqual(expect.arrayContaining([{ mine: true }]));
    expect(words(walk(el?.props.children))).toEqual(['💪🔥', '3']);
  });

  it('one reaction shows no number', () => {
    const el = byId(draw({ pill: { ...pill, emojis: ['❤️'], countLabel: null, mine: false } }), 'message-reactions');
    expect(words(walk(el?.props.children))).toEqual(['❤️']);
  });

  it('theirs: the pill comes first under the bubble; mine: last (the outer corner)', () => {
    const order = (mine: boolean) => {
      const els = draw({ pill, mine });
      const meta = els.find((e) => e.props.testID === 'message-meta');
      return walk(meta?.props.children).filter((e) => e.props.testID === 'message-reactions' || e.type === 'Text').map((e) => (e.props.testID === 'message-reactions' ? 'pill' : 'text'))[0];
    };
    expect(order(false)).toBe('pill');
    expect(order(true)).toBe('text');
  });

  it('a message still on its way has no pill and no "Edited"', () => {
    const els = draw({ item: { clientMsgId: 'c9', body: 'hi', imagePaths: [], createdAt: '2026-12-26T17:32:00Z', state: 'sending' }, mine: true, pill });
    expect(byId(els, 'message-reactions')).toBeUndefined();
    expect(words(els)).toEqual(['hi', 'Sending…']);
  });
});

describe('Bubble: press and hold, and the ways in (chat actions PR 9, pictures hold-1, react-1, edit-1)', () => {
  const hold = vi.fn();

  it('someone else\'s message: ··· after the time, read out with their name, and it opens what a long press does', () => {
    const els = draw({ sender: 'Lena', onLongPress: hold });
    expect(words(els)).toEqual(['Lena', 'I’ll bring the bands', '5:32 pm', '···']);
    const options = byId(els, 'message-options');
    expect(options?.props.accessibilityLabel).toBe('Message options, from Lena');
    expect(options?.props.onPress).toBe(hold);
    expect(els.filter((e) => e.props.onLongPress === hold).length).toBeGreaterThan(0);
  });

  it('my message: ··· comes before the time (picture hold-1)', () => {
    const els = draw({ mine: true, onLongPress: hold });
    expect(words(els)).toEqual(['I’ll bring the bands', '···', '5:32 pm']);
    expect(byId(els, 'message-options')?.props.accessibilityLabel).toBe('Message options, your message');
  });

  it('the coach in the private chat has no name line: ··· says "from your coach"', () => {
    expect(byId(draw({ from: 'your coach', onLongPress: hold }), 'message-options')?.props.accessibilityLabel).toBe('Message options, from your coach');
  });

  it('a message still on its way has no ···, and nothing to hold (rule G)', () => {
    const item = { clientMsgId: 'c9', body: 'On my way', imagePaths: [] as string[], createdAt: message.createdAt, state: 'sending' as const };
    const els = draw({ item, mine: true });
    expect(byId(els, 'message-options')).toBeUndefined();
    expect(els.some((e) => typeof e.props.onLongPress === 'function')).toBe(false);
  });

  it('the pill is a button that opens who reacted', () => {
    const open = vi.fn();
    const el = byId(draw({ pill, onOpenReactions: open }), 'message-reactions');
    expect(el?.type).toBe('Pressable');
    expect(el?.props.accessibilityLabel).toBe(`${pill.label}. Show who reacted`);
    expect(el?.props.onPress).toBe(open);
  });

  it('held: the message alone, with no name, time, "Seen", ··· or pill (picture hold-1)', () => {
    const els = draw({ sender: 'Lena', seen: true, pill, onLongPress: hold, heldMaxHeight: 300 });
    expect(words(els)).toEqual(['I’ll bring the bands']);
    const held = byId(els, 'message-held');
    expect(held?.props.style).toEqual(expect.arrayContaining([{ backgroundColor: 'their-fill', maxHeight: 300 }]));
    expect(byId(els, 'message')).toBeUndefined();
    // Short enough to fit: nothing fades out.
    expect(els.some((e) => e.type === 'Svg')).toBe(false);
  });

  it('held and taller than the room it has: cut off there, fading into its own colour (picture big-1)', () => {
    measured.height = 520;
    const els = draw({ mine: true, onLongPress: hold, heldMaxHeight: 300 });
    measured.height = 0;
    expect(els.some((e) => e.type === 'Svg')).toBe(true);
    expect(els.filter((e) => e.type === 'Stop').map((e) => e.props.stopColor)).toEqual(['mine-fill', 'mine-fill']);
  });

  it('the message being edited is outlined (picture edit-1)', () => {
    const lit = (els: El[]) => els.some((e) => [e.props.style].flat(3).some((x) => x && typeof x === 'object' && 'lit' in x));
    expect(lit(draw({ mine: true, lit: true }))).toBe(true);
    expect(lit(draw({ mine: true }))).toBe(false);
  });
});
