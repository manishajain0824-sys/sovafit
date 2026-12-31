import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags, and the one piece of state (the
// held message's full height, measured on layout) is set from here.
const measured = vi.hoisted(() => ({ height: 0, wrappedFor: null as string | null, fontScale: 1, os: 'ios' }));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (initial: unknown) => [initial === null ? measured.wrappedFor : measured.height, () => undefined] }));
vi.mock('react-native', () => ({
  Platform: { get OS() { return measured.os; } },
  Image: 'Image',
  Linking: { openURL: () => undefined },
  StyleSheet: { create: (s: unknown) => s },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ fontScale: measured.fontScale }),
}));
vi.mock('@/theme/theme', () => ({ palette: { text2: 'text2', primary: 'primary' }, pressedOpacity: 0.75, radius: {}, space: {} }));
vi.mock('@caltracker/design-tokens', () => ({ cardLevels: { light: { edge: 'edge' } }, colors: { light: {} } }));
vi.mock('@/theme/pressed', () => ({ withPressed: (s: unknown) => s }));
vi.mock('@/theme/italic', () => ({ italicFont: () => ({ fontStyle: 'italic' }) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), scheme: 'light' }) }));
vi.mock('@/components/messages/quote-box', () => ({ QuoteBox: 'QuoteBox' }));
vi.mock('@/components/photo/sharp-photo', () => ({ SharpPhoto: 'SharpPhoto', }));
vi.mock('@/lib/workouts', () => ({ initials: (name: string) => name.slice(0, 1) }));
vi.mock('@/components/ui/painter-coach', () => ({
  bubbleFill: (mine: boolean) => (mine ? 'mine-fill' : 'their-fill'),
  bubbleEdge: (mine: boolean) => (mine ? 'mine-edge' : 'their-edge'),
  bubbleStyle: (mine: boolean, _scheme: string, tail: boolean) => ({ bubble: mine ? 'mine' : 'theirs', tail }),
  chatAvatarStyle: () => ({}),
  litBubbleStyle: () => ({ lit: true }),
  reactionPillStyle: (mine: boolean) => ({ face: { mine }, count: {} }),
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient', Path: 'Path', Rect: 'Rect', Stop: 'Stop' }));
vi.mock('@/lib/chat-format', async () => ({ ...(await import('../../lib/chat-format')), clockTime: () => '5:32 pm' }));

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
// The words on screen; the unseen copy of the time that keeps room for it after the last line is left out.
const words = (els: El[]) => els.filter((e) => e.type === 'Text' && e.props.testID !== 'message-time-room').map((e) => [e.props.children].flat(3).filter((c) => typeof c === 'string').join(''));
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
  it('"Edited", the time and "Seen" sit inside the bubble in that order; the pill is under it', () => {
    const els = draw({ item: { ...message, editedAt: '2026-12-26T17:40:00Z' }, mine: true, seen: true, pill });
    expect(words(els)).toEqual(['I’ll bring the bands', 'Edited · 5:32 pm', ' · Seen', '💪🔥', '3']);
    expect(byId(els, 'message-seen')?.props.accessibilityLabel).toBe('Seen');
    expect(words(walk(byId(els, 'message-bubble')))).toEqual(['I’ll bring the bands', 'Edited · 5:32 pm', ' · Seen']);
  });

  it('a seen message with nothing else: the time, then "Seen"', () => {
    expect(words(draw({ mine: true, seen: true }))).toEqual(['I’ll bring the bands', '5:32 pm', ' · Seen']);
  });

  it('the coach\'s message: the time inside the bubble, then the pill', () => {
    expect(words(draw({ pill }))).toEqual(['I’ll bring the bands', '5:32 pm', '💪🔥', '3']);
  });

  it('room for the time is kept after the last line, without breaking it apart', () => {
    const room = byId(draw({ mine: true, seen: true }), 'message-time-room');
    expect([room?.props.children].flat().join('')).toBe('\u20035:32\u00a0pm\u00a0·\u00a0Seen');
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

  it('a deleted line is italic through italicFont, which iPhone needs', () => {
    const item = { ...message, removed: true, deleted: 'sender' as const, deletedAt: 't', editedAt: null };
    const line = draw({ item }).find((e) => e.type === 'Text' && [e.props.children].flat().includes('This message was deleted'));
    expect([line?.props.style].flat(3)).toContainEqual({ fontStyle: 'italic' });
  });
});

describe('Bubble: edited, deleted and reactions (group chat, display only)', () => {
  it('a plain message shows its words and the time, nothing else', () => {
    const els = draw({});
    expect(words(els)).toEqual(['I’ll bring the bands', '5:32 pm']);
    expect(byId(els, 'message-reactions')).toBeUndefined();
  });

  it('an edited message says so beside the time', () => {
    expect(words(draw({ item: { ...message, editedAt: '2026-12-26T17:40:00Z' }, mine: true }))).toEqual(['I’ll bring the bands', 'Edited · 5:32 pm']);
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

  it('a message still on its way has no pill and no "Edited"', () => {
    const els = draw({ item: { clientMsgId: 'c9', body: 'hi', imagePaths: [], createdAt: '2026-12-26T17:32:00Z', state: 'sending' }, mine: true, pill });
    expect(byId(els, 'message-reactions')).toBeUndefined();
    expect(words(els)).toEqual(['hi', 'Sending…']);
  });
});

describe('Bubble: press and hold, and the ways in (chat actions PR 9, pictures hold-1, react-1, edit-1)', () => {
  const hold = vi.fn();

  const actionsOf = (els: El[]) => els.filter((e) => e.props.accessibilityActions);
  const open = (els: El[]) => (actionsOf(els)[0]?.props.onAccessibilityAction as (e: unknown) => void)({ nativeEvent: { actionName: 'options' } });

  it('no ··· anywhere; a screen reader opens the menu from the message itself, read out with their name', () => {
    const els = draw({ sender: 'Lena', onLongPress: hold });
    expect(words(els)).toEqual(['Lena', 'I’ll bring the bands', '5:32 pm']);
    expect(byId(els, 'message-options')).toBeUndefined();
    const [said] = actionsOf(els);
    expect(said?.props.accessible).toBe(true);
    expect(said?.props.accessibilityLabel).toBe('I’ll bring the bands');
    expect(said?.props.accessibilityActions).toEqual([{ name: 'options', label: 'Message options, from Lena' }]);
    hold.mockClear();
    open(els);
    expect(hold).toHaveBeenCalledOnce();
    expect(els.filter((e) => e.props.onLongPress === hold).length).toBeGreaterThan(0);
  });

  it('my message and the coach\'s say whose options they are', () => {
    expect(actionsOf(draw({ mine: true, onLongPress: hold }))[0]?.props.accessibilityActions).toEqual([{ name: 'options', label: 'Message options, your message' }]);
    expect(actionsOf(draw({ from: 'your coach', onLongPress: hold }))[0]?.props.accessibilityActions).toEqual([{ name: 'options', label: 'Message options, from your coach' }]);
  });

  it('a photo with no words: the photo and the time both offer the menu', () => {
    const els = draw({ item: { ...message, body: '', imagePaths: ['p'] }, urls: { p: 'u' }, onLongPress: hold });
    expect(actionsOf(els).map((e) => e.props.accessibilityLabel)).toEqual(['Open photo 1', '5:32 pm']);
  });

  it('a message still on its way has no menu and nothing to hold (rule G)', () => {
    const item = { clientMsgId: 'c9', body: 'On my way', imagePaths: [] as string[], createdAt: message.createdAt, state: 'sending' as const };
    const els = draw({ item, mine: true });
    expect(actionsOf(els)).toEqual([]);
    expect(els.some((e) => typeof e.props.onLongPress === 'function')).toBe(false);
  });

  it('the pill is a button that opens who reacted', () => {
    const open = vi.fn();
    const el = byId(draw({ pill, onOpenReactions: open }), 'message-reactions');
    expect(el?.type).toBe('Pressable');
    expect(el?.props.accessibilityLabel).toBe(`${pill.label}. Show who reacted`);
    expect(el?.props.onPress).toBe(open);
  });

  it('held: the bubble with its name and time, and no pill (pictures 7)', () => {
    const els = draw({ sender: 'Lena', group: true, pill, onLongPress: hold, heldMaxHeight: 300 });
    expect(words(els)).toEqual(['Lena', 'I’ll bring the bands', '5:32 pm']);
    const held = byId(els, 'message-held');
    expect(held?.props.style).toEqual(expect.arrayContaining([{ bubble: 'theirs', tail: false }, { maxHeight: 300 }]));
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

describe('Bubble: runs of messages (pictures 2 and 5)', () => {
  const flat = (e: El | undefined) => Object.assign({}, ...[e?.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;

  it('a new sender stands 13 apart, the same sender 6', () => {
    expect(flat(byId(draw({ first: true }), 'message')).marginTop).toBe(13);
    expect(flat(byId(draw({ first: false }), 'message')).marginTop).toBe(6);
  });

  it('the tail is on the last bubble of a run only, on the sender\'s side', () => {
    expect(flat(byId(draw({ last: true }), 'message-bubble')).tail).toBe(true);
    expect(flat(byId(draw({ last: false }), 'message-bubble')).tail).toBe(false);
    expect(byId(draw({ last: true }), 'bubble-tail')).toBeDefined();
    expect(byId(draw({ last: false }), 'bubble-tail')).toBeUndefined();
    expect(flat(byId(draw({ mine: true }), 'bubble-tail')).right).toBe(-9);
    expect(flat(byId(draw({}), 'bubble-tail')).left).toBe(-9);
  });

  it('the tail is drawn under the words and the time, so it never cuts off the last letter of the time', () => {
    const els = draw({ mine: true, seen: true });
    const at = (id: string) => els.findIndex((e) => e.props.testID === id);
    expect(at('bubble-tail')).toBeLessThan(at('message-meta'));
  });

  it('the initials are the person\'s own, not the "Coach" in front of the name', () => {
    const shown = words(draw({ group: true, sender: 'Coach Sam', initialsOf: 'Sam Taylor' }));
    // (initials() is mocked to the first letter: "S" of the person, never "C" of "Coach".)
    expect(shown).toContain('S');
    expect(shown).not.toContain('C');
  });

  it('the time takes a short row of its own only when it did not fit after the words', () => {
    measured.wrappedFor = 'I’ll bring the bands|5:32 pm|1';
    const els = draw({});
    measured.wrappedFor = null;
    expect(byId(els, 'message-time-room')).toBeUndefined();
    expect(flat(byId(els, 'message-meta')).marginTop).toBe(2);
    expect(words(els)).toEqual(['I’ll bring the bands', '5:32 pm']);
    expect(flat(byId(draw({}), 'message-meta')).position).toBe('absolute');
  });

  it('largest text: no initials column, and the rows are wider', () => {
    measured.fontScale = 3.12;
    const els = draw({ group: true, sender: 'Lena' });
    measured.fontScale = 1;
    expect(byId(els, 'message-initials')).toBeUndefined();
    expect(flat(byId(els, 'message')).maxWidth).toBe('92%');
    expect(flat(byId(draw({}), 'message')).maxWidth).toBe('84%');
  });

  it('group: the name only in the first bubble, and still read out with the later ones', () => {
    expect(words(draw({ group: true, sender: 'Lena', first: true, last: false }))).toEqual(['Lena', 'I’ll bring the bands', '5:32 pm']);
    const later = draw({ group: true, sender: 'Lena', first: false, last: false });
    expect(words(later)).toEqual(['I’ll bring the bands', '5:32 pm']);
    expect(later.some((e) => e.props.accessibilityLabel === 'Lena: I’ll bring the bands')).toBe(true);
  });

  it('group: initials beside the last bubble of a run, the same room kept beside the others, hidden from screen readers', () => {
    const last = byId(draw({ group: true, sender: 'Lena', last: true }), 'message-initials');
    expect(words(walk(last?.props.children))).toEqual(['L']);
    expect(last?.props.accessibilityElementsHidden).toBe(true);
    const earlier = byId(draw({ group: true, sender: 'Lena', last: false }), 'message-initials');
    expect(flat(earlier).opacity).toBe(0);
  });

  it('no initials on my own messages or in the coach chat', () => {
    expect(byId(draw({ group: true, mine: true }), 'message-initials')).toBeUndefined();
    expect(byId(draw({}), 'message-initials')).toBeUndefined();
  });

  it('a photo is 220 x 170 and fills it', () => {
    const photo = draw({ item: { ...message, imagePaths: ['p'] }, urls: { p: 'u' } }).find((e) => e.type === 'SharpPhoto');
    expect(photo?.props).toMatchObject({ size: { width: 220, height: 170 }, fit: 'cover' });
  });
});

describe('Bubble: an answer to another message', () => {
  const quote = { replyToId: '0', who: 'Sam', words: 'Log your protein', camera: false, italic: false, thumbUrl: undefined };
  const onOpenQuote = () => undefined;

  it('draws the quote above the words; a tap goes to it', () => {
    const els = draw({ quote, onOpenQuote });
    const box = els.find((e) => e.type === 'QuoteBox');
    expect(box?.props.onPress).toBe(onOpenQuote);
    expect(els.indexOf(box as El)).toBeLessThan(els.findIndex((e) => e.type === 'Text' && e.props.testID !== 'message-time-room' && JSON.stringify(e.props.children).includes('bands')));
  });

  it('keeps a bubble with a quote inside its column, however long the quote is (it ran off screen at the largest text)', () => {
    const flat = (els: El[]) => Object.assign({}, ...[byId(els, 'message-bubble')?.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    expect(flat(draw({ quote, onOpenQuote })).maxWidth).toBe('100%');
    expect(flat(draw({})).maxWidth).toBeUndefined();
  });

  it('a held bubble keeps the quote but cannot jump', () => {
    expect(draw({ quote, onOpenQuote, heldMaxHeight: 400 }).find((e) => e.type === 'QuoteBox')?.props.onPress).toBeUndefined();
  });

  it('a deleted answer keeps no quote', () => {
    expect(draw({ item: { ...message, removed: true }, quote, onOpenQuote }).some((e) => e.type === 'QuoteBox')).toBe(false);
  });

  it('lights up like the edited one after a jump', () => {
    expect(JSON.stringify(byId(draw({ flash: true }), 'message-bubble')?.props.style)).toContain('"lit":true');
  });
});

describe('Bubble: the room kept for the time is never seen', () => {
  const roomColor = async (os: string) => {
    measured.os = os;
    vi.resetModules();
    const fresh = await import('./bubble');
    const els = walk(fresh.Bubble({ item: message, mine: false, seen: false, timeZone: 'UTC', urls: {}, onRetry: () => undefined, onDelete: () => undefined, onOpenPhoto: () => undefined }));
    measured.os = 'ios';
    const style = [byId(els, 'message-time-room')?.props.style].flat(3) as ({ color?: string } | undefined)[];
    return style.reduce<string | undefined>((color, s) => s?.color ?? color, undefined);
  };

  it('iPhone: transparent', async () => {
    expect(await roomColor('ios')).toBe('transparent');
  });

  it('Android: not "transparent" (a zero colour there is painted as the words are), but too faint to see', async () => {
    expect(await roomColor('android')).toBe('#00000001');
  });
});
