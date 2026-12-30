// Stopwatch laps on the full-screen view (MJ, 28 Dec 2026; feedback/2026-12-28-stopwatch-laps/APPROVED.md).
// In its own file, apart from tool-row.test.tsx: the Timer's tests there stay as they are.
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s, }, Text: 'Text', View: 'View', Pressable: 'Pressable', FlatList: 'FlatList' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', Divider: 'Divider' }));
vi.mock('@/lib/time-wheel', () => ({ presetLabel: (s: number) => `${s} s`, TIME_PRESETS: [15, 30, 45, 60, 90, 120, 180, 300, 600] }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'x' }));
vi.mock('@/theme/theme', () => ({ palette: { copperText: 'ACCENT', text: 'TEXT', text2: 'TEXT2' }, pressedOpacity: 0.7 }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), radius: { pill: 20 }, space: [0, 4, 8, 12, 16], scheme: 'light' }) }));

const { BigTimerView } = await import('./big-timer-view');
const { STOPWATCH_IDLE, lapButtonsStacked, stopwatchLap, stopwatchLapRows, stopwatchSideButton, stopwatchToggle } = await import('../../lib/stopwatch');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const kids = (c: unknown): El[] => (Array.isArray(c) ? c.flat(Infinity) : [c]).filter((x): x is El => typeof x === 'object' && x !== null);
function find(el: El, pred: (e: El) => boolean, out: El[] = []): El[] {
  if (typeof el.type === 'function') return find((el.type as (p: unknown) => El)(el.props), pred, out);
  // React.memo: the component is under `.type`.
  const inner = (el.type as { type?: unknown } | null)?.type;
  if (typeof inner === 'function') return find((inner as (p: unknown) => El)(el.props), pred, out);
  if (pred(el)) out.push(el);
  for (const k of kids(el.props.children)) find(k, pred, out);
  return out;
}
const byId = (el: El, id: string): El[] => find(el, (e) => e.props.testID === id);
const flat = (style: unknown): Record<string, unknown> => {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flat)) as Record<string, unknown>;
  return typeof style === 'object' && style !== null ? (style as Record<string, unknown>) : {};
};
const ids = (el: El): string[] => find(el, (e) => typeof e.props.testID === 'string').map((e) => String(e.props.testID));

const noop = () => {};
const base = { visible: true, title: 'Stopwatch', time: '2:31', running: true, primaryLabel: 'Pause', onPrimary: noop, onClose: noop, testID: 'big' };
const watch = [47_000, 93_000, 137_000].reduce((w, t) => stopwatchLap(w, t), stopwatchToggle(STOPWATCH_IDLE, 0));
const rows = stopwatchLapRows(watch, 151_000);
const view = (extra: object = {}) => BigTimerView({ ...base, ...extra }) as unknown as El;

describe('the full-screen stopwatch: Lap and Reset beside the main button', () => {
  it('running: Lap (secondary) LEFT of Pause (primary), in one row, equal widths', () => {
    const calls: string[] = [];
    const el = view({ onPrimary: () => calls.push('pause'), side: { id: 'lap', label: 'Lap', onPress: () => calls.push('lap') } });
    const row = find(el, (e) => flat(e.props.style).flexDirection === 'row' && byId(e, 'big-lap').length === 1 && byId(e, 'big-primary').length === 1);
    expect(row).toHaveLength(1);
    const buttons = find(row[0], (e) => e.type === 'Button');
    expect(buttons.map((b) => [b.props.testID, b.props.title, b.props.variant ?? 'primary'])).toEqual([['big-lap', 'Lap', 'secondary'], ['big-primary', 'Pause', 'primary']]);
    for (const b of buttons) (b.props.onPress as () => void)();
    expect(calls).toEqual(['lap', 'pause']);
    const halves = kids((row[0]).props.children).map((h) => flat(h.props.style).flex);
    expect(halves).toEqual([1, 1]);
  });
  it('paused: Reset left of Resume', () => {
    const el = view({ running: false, primaryLabel: 'Resume', side: { id: 'reset', label: 'Reset', onPress: noop } });
    expect(find(el, (e) => e.type === 'Button').map((b) => b.props.title)).toEqual(['Reset', 'Resume']);
  });
  it('large text: the two stack, the main button on top, both full width', () => {
    const el = view({ side: { id: 'lap', label: 'Lap', onPress: noop, stacked: true } });
    const buttons = find(el, (e) => e.type === 'Button');
    expect(buttons.map((b) => b.props.title)).toEqual(['Pause', 'Lap']);
    expect(find(el, (e) => flat(e.props.style).flexDirection === 'row' && byId(e, 'big-lap').length === 1)).toHaveLength(0);
  });
  it('which button: Lap while it runs, Reset while paused with time on it, none before Start (one full-width Start)', () => {
    expect(stopwatchSideButton(true, 5_000)).toEqual({ id: 'lap', label: 'Lap' });
    expect(stopwatchSideButton(true, 0)).toEqual({ id: 'lap', label: 'Lap' });
    expect(stopwatchSideButton(false, 5_000)).toEqual({ id: 'reset', label: 'Reset' });
    expect(stopwatchSideButton(false, 0)).toBeNull();
    expect(find(view({ running: false, primaryLabel: 'Start', side: null }), (e) => e.type === 'Button').map((b) => b.props.title)).toEqual(['Start']);
  });
  it('stacks from the accessibility sizes, and sooner only on a screen narrower than an iPhone', () => {
    expect(lapButtonsStacked(1, 375)).toBe(false);
    expect(lapButtonsStacked(1.35, 375)).toBe(false);
    expect(lapButtonsStacked(1.5, 430)).toBe(true);
    expect(lapButtonsStacked(3.1, 375)).toBe(true);
    expect(lapButtonsStacked(1, 320)).toBe(false);
    expect(lapButtonsStacked(1.3, 320)).toBe(true);
  });
});

describe('the full-screen stopwatch: the lap list', () => {
  const el = view({ side: { id: 'lap', label: 'Lap', onPress: noop }, laps: rows });
  const card = byId(el, 'big-laps')[0];
  const list = byId(el, 'big-lap-list')[0];
  const line = (n: number) => (list.props.renderItem as (i: { item: unknown }) => El)({ item: rows.find((r) => r.n === n) });
  const cells = (e: El) => find(e, (x) => x.type === 'Text').map((t) => ({ text: String(t.props.children), color: flat(t.props.style).color, lines: t.props.numberOfLines, fit: t.props.adjustsFontSizeToFit }));

  it('no laps: no card, and the time stays centred as before', () => {
    for (const laps of [null, []]) {
      const plain = view({ laps });
      expect(byId(plain, 'big-laps')).toHaveLength(0);
      expect(flat((find(plain, (e) => byId(e, 'big-time').length === 1 && e.type === 'View').pop() as El).props.style).flex).toBe(1);
    }
  });
  it('with laps: the time moves up and a hero card with Laps | Time | Total sits under it', () => {
    expect(card.type).toBe('Card');
    expect(card.props.variant).toBe('hero');
    expect(flat(card.props.style).flex).toBe(1);
    expect(flat((find(el, (e) => byId(e, 'big-time').length === 1 && e.type === 'View').pop() as El).props.style).flex).toBeUndefined();
    const head = kids(card.props.children)[0];
    expect(cells(head).map((c) => c.text)).toEqual(['Laps', 'Time', 'Total']);
  });
  it('"Laps" is a column label like Time and Total: the same small grey text, not a card title (look check, 28 Dec)', () => {
    const labels = find(kids(card.props.children)[0], (x) => x.type === 'Text').map((t) => flat(t.props.style));
    expect(labels.map((l) => l.fontSize)).toEqual([13, 13, 13]);
    expect(labels.map((l) => l.color)).toEqual(['TEXT2', 'TEXT2', 'TEXT2']);
    expect(new Set(labels.map((l) => l.fontFamily)).size).toBe(1);
    // It still takes the room left of the two number columns, so Time and Total stay over their numbers.
    expect(labels[0].flex).toBe(1);
    expect(labels.slice(1).map((l) => l.width)).toEqual([92, 92]);
  });
  it('the list scrolls inside the card (the header, the time and the buttons are outside it), newest first', () => {
    expect(list.type).toBe('FlatList');
    expect((list.props.data as { n: number }[]).map((r) => r.n)).toEqual([4, 3, 2, 1]);
    expect(byId(list, 'big-primary')).toHaveLength(0);
    const order = ids(el);
    expect(order.indexOf('big-time')).toBeLessThan(order.indexOf('big-laps'));
    expect(order.indexOf('big-laps')).toBeLessThan(order.indexOf('big-primary'));
  });
  it('the lap being timed is the top row, its name and time in the accent colour; the others in the text colour', () => {
    expect(cells(line(4))).toEqual([
      { text: 'Lap 4', color: 'ACCENT', lines: 1, fit: true },
      { text: '0:14', color: 'ACCENT', lines: 1, fit: true },
      { text: '2:31', color: 'TEXT2', lines: 1, fit: true },
    ]);
    expect(cells(line(3)).map((c) => [c.text, c.color])).toEqual([['Lap 3', 'TEXT'], ['0:44', 'TEXT'], ['2:17', 'TEXT2']]);
  });
  it('paused: every row in the text colour', () => {
    const paused = stopwatchLapRows(stopwatchToggle(watch, 151_000), 0);
    const top = (list.props.renderItem as (i: { item: unknown }) => El)({ item: paused[0] });
    expect(cells(top).map((c) => [c.text, c.color])).toEqual([['Lap 4', 'TEXT'], ['0:14', 'TEXT'], ['2:31', 'TEXT2']]);
  });
  it('VoiceOver reads a row as one line, and the counting row never carries its time', () => {
    const three = find(line(3), (e) => e.props.testID === 'lap-row-3')[0];
    expect(three.props.accessible).toBe(true);
    expect(three.props.accessibilityLabel).toBe('Lap 3, 44 seconds, total 2 minutes 17 seconds');
    expect((find(line(4), (e) => e.props.testID === 'lap-row-4')[0]).props.accessibilityLabel).toBe('Lap 4, being timed');
  });
  it('a row is memoised on what it shows: a tick redraws only the row whose time changed', () => {
    const same = (line(3).type as { compare?: (a: unknown, b: unknown) => boolean }).compare;
    if (!same) throw new Error('LapLine is not memoised with its own comparison');
    const later = stopwatchLapRows(watch, 152_000);
    expect(same({ row: rows[1] }, { row: later[1] })).toBe(true);
    expect(same({ row: rows[0] }, { row: later[0] })).toBe(false);
    expect(same({ row: rows[0] }, { row: stopwatchLapRows(watch, 151_400)[0] })).toBe(true);
    // Pause: the top row changes (colour and words), a finished one does not.
    const paused = stopwatchLapRows(stopwatchToggle(watch, 151_000), 0);
    expect(same({ row: rows[0] }, { row: paused[0] })).toBe(false);
    expect(same({ row: rows[1] }, { row: paused[1] })).toBe(true);
    expect(rows[1]).not.toBe(later[1]);
  });
  it('numbers are one line and shrink to their column, so an hour ("1:01:01") is never cut off', () => {
    for (const c of cells(line(4))) expect([c.lines, c.fit]).toEqual([1, true]);
  });
});

describe('the Timer on the same view is drawn as before', () => {
  it('no side button, no lap card: the main button with Restart under it', () => {
    const el = BigTimerView({ visible: true, title: 'Timer', time: '0:30', running: true, primaryLabel: 'Stop timer', onPrimary: noop, resetLabel: 'Restart', onReset: noop, onClose: noop, testID: 'big' }) as unknown as El;
    expect(find(el, (e) => e.type === 'Button').map((b) => [b.props.testID, b.props.title, b.props.variant ?? 'primary'])).toEqual([['big-primary', 'Stop timer', 'primary'], ['big-reset', 'Restart', 'secondary']]);
    expect(byId(el, 'big-laps')).toHaveLength(0);
    expect(ids(el)).toEqual(['big', 'big-close', 'big-time', 'big-primary', 'big-reset']);
  });
});
