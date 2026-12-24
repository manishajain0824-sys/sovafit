import { beforeEach, describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): state and refs live in slots, so a second call shows the change.
let slots: unknown[] = [];
let slot = 0;
const next = (init: () => unknown): number => {
  if (slot >= slots.length) slots.push(init());
  return slot++;
};
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (v: unknown) => {
    const n = next(() => (typeof v === 'function' ? (v as () => unknown)() : v));
    return [slots[n], (to: unknown) => void (slots[n] = to)];
  },
  useRef: (v: unknown) => slots[next(() => ({ current: v }))],
  useEffect: () => undefined,
}));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/components/ui', () => ({ Card: 'Card' }));
vi.mock('@/lib/recipe-steps', () => import('../../lib/recipe-steps'));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/theme/italic', () => ({ italicLetter: {} }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75 }));
vi.mock('./food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} }, runFont: (r: unknown) => r }));
vi.mock('./icons', () => ({ NumberedListIcon: 'NumberedListIcon', RedoIcon: 'RedoIcon', UndoIcon: 'UndoIcon' }));

const { InstructionsCard } = await import('./recipe-instructions');

type Sel = { start: number; end: number };
type P = {
  testID?: string; children?: unknown; style?: unknown; selection?: Sel; onPress?: () => void; disabled?: boolean; accessibilityState?: { selected?: boolean; disabled?: boolean };
  onChangeText?: (t: string) => void; onSelectionChange?: (e: { nativeEvent: { selection: Sel } }) => void;
};
type El = { type: unknown; props: P };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') return walk((el.type as (p: P) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};

const onChange = vi.fn();
const draw = (text = '') => {
  slot = 0;
  const els = walk(InstructionsCard({ start: { text, marks: [] }, onChange, typing: {} }));
  const get = (id: string): P => {
    const found = els.find((e) => e.props.testID === `recipe-howto-${id}`);
    if (!found) throw new Error(`no ${id}`);
    return found.props;
  };
  const runs = walk(get('input').children).filter((e) => typeof e.props.children === 'string');
  return { get, runs, select: (start: number, end: number) => get('input').onSelectionChange?.({ nativeEvent: { selection: { start, end } } }) };
};

beforeEach(() => {
  slots = [];
  onChange.mockClear();
});

describe('the Instructions box', () => {
  it('Bold styles the selection, shows it, saves it and puts the selection back', () => {
    draw('Mix the oats').select(4, 7);
    draw().get('bold').onPress?.();
    const now = draw();
    expect(now.runs.map((r) => [r.props.children, r.props.style])).toEqual([
      ['Mix ', { text: 'Mix ', bold: false, italic: false }],
      ['the', { text: 'the', bold: true, italic: false }],
      [' oats', { text: ' oats', bold: false, italic: false }],
    ]);
    expect(onChange).toHaveBeenCalledWith({ text: 'Mix the oats', marks: [{ from: 4, to: 7, style: 'b' }] });
    expect(now.get('input').selection).toEqual({ start: 4, end: 7 });
    expect(now.get('bold').accessibilityState?.selected).toBe(true);
    expect(now.get('italic').accessibilityState?.selected).toBe(false);
  });

  it('two changes before it is drawn again (iPhone autocorrect) both count', () => {
    const box = draw('teh');
    box.get('input').onChangeText?.('the');
    box.get('input').onChangeText?.('the ');
    expect(onChange).toHaveBeenLastCalledWith({ text: 'the ', marks: [] });
    draw().get('undo').onPress?.();
    expect(onChange).toHaveBeenLastCalledWith({ text: 'the', marks: [] });
  });

  it('the list button numbers the last line when the box was never tapped, and moves the cursor along', () => {
    draw('Mix').get('list').onPress?.();
    expect(onChange).toHaveBeenCalledWith({ text: '1. Mix', marks: [] });
    expect(draw().get('input').selection).toEqual({ start: 6, end: 6 });
  });

  it('a second Return ends the list although iPhone reports the old cursor late', () => {
    const at = (n: number) => draw().select(n, n);
    draw('1. Mix').get('input').onChangeText?.('1. Mix\n');
    expect(onChange).toHaveBeenLastCalledWith({ text: '1. Mix\n2. ', marks: [] });
    at(7); // late: before "2. " was added
    draw().get('input').onChangeText?.('1. Mix\n2. \n');
    expect(onChange).toHaveBeenLastCalledWith({ text: '1. Mix\n', marks: [] });
  });

  it('Bold on a new number counts for what is typed there, although iPhone reports the old cursor late', () => {
    draw('1. Mix').get('input').onChangeText?.('1. Mix\n');
    draw().select(7, 7);
    draw().get('bold').onPress?.();
    draw().get('input').onChangeText?.('1. Mix\n2. A');
    expect(onChange).toHaveBeenLastCalledWith({ text: '1. Mix\n2. A', marks: [{ from: 10, to: 11, style: 'b' }] });
  });

  it('only one late report is ignored: a later tap on the same place counts', () => {
    draw('1. Mix').get('input').onChangeText?.('1. Mix\n');
    draw().select(7, 7);
    draw().select(7, 7);
    draw().get('input').onChangeText?.('1. Mix\nA2. ');
    draw().get('undo').onPress?.();
    expect(draw().get('input').selection).toEqual({ start: 7, end: 7 });
  });

  it('typing on lets go of the cursor a button or a new number held', () => {
    draw('1. Mix').get('input').onChangeText?.('1. Mix\n');
    expect(draw().get('input').selection).toEqual({ start: 10, end: 10 });
    draw().get('input').onChangeText?.('1. Mix\n2. A');
    expect(draw().get('input').selection).toBeUndefined();
  });

  it('Undo and Redo put the selection back', () => {
    draw('Mix the oats').select(4, 7);
    draw().get('bold').onPress?.();
    draw().select(0, 0);
    draw().get('undo').onPress?.();
    expect(draw().get('input').selection).toEqual({ start: 4, end: 7 });
    draw().select(12, 12);
    draw().get('redo').onPress?.();
    expect(draw().get('input').selection).toEqual({ start: 0, end: 0 });
  });

  it('Undo and Redo read as unavailable with nothing to do, but keep taking the tap', () => {
    const box = draw('Mix');
    for (const id of ['undo', 'redo']) {
      expect(box.get(id).accessibilityState?.disabled).toBe(true);
      expect(box.get(id).disabled).toBeUndefined();
      box.get(id).onPress?.();
    }
    expect(onChange).not.toHaveBeenCalled();
    box.get('list').onPress?.();
    expect(draw().get('undo').accessibilityState?.disabled).toBe(false);
  });

  it('moving the cursor alone is not a change of the recipe', () => {
    draw('Mix').get('bold').onPress?.();
    draw().select(0, 0);
    expect(onChange).not.toHaveBeenCalled();
  });
});
