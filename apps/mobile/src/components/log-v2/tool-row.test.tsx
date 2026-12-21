import { describe, expect, it, vi } from 'vitest';

// Plain functions are called directly and the returned element trees walked; no renderer, no native modules.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s }, Text: 'Text', View: 'View', Pressable: 'Pressable' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui', () => ({ Button: 'Button' }));
vi.mock('@/components/ui/painter-logger', () => ({ toolPillStyle: () => ({}) }));
vi.mock('@/lib/time-wheel', () => ({ presetLabel: (s: number) => `${s} s`, TIME_PRESETS: [15, 30, 45, 60, 90, 120, 180, 300, 600] }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'x' }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.7 }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), radius: { pill: 20 }, space: [0, 4, 8, 12, 16], scheme: 'light' }) }));

const { SegmentBar } = await import('./segment-bar');
const { BigTimerView, BIG_TIME_SIZE } = await import('./big-timer-view');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const kids = (c: unknown): El[] => (Array.isArray(c) ? c.flat(Infinity) : [c]).filter((x): x is El => typeof x === 'object' && x !== null);
// Function components (Segment, Icon) are called to expand them; hooks-free ones only.
function find(el: El, pred: (e: El) => boolean, out: El[] = []): El[] {
  if (typeof el.type === 'function') return find((el.type as (p: unknown) => El)(el.props), pred, out);
  if (pred(el)) out.push(el);
  for (const k of kids(el.props.children)) find(k, pred, out);
  return out;
}
const texts = (el: El): string[] => {
  const out: string[] = [];
  const walk = (c: unknown) => {
    if (typeof c === 'string' || typeof c === 'number') out.push(String(c));
    else if (Array.isArray(c)) c.forEach(walk);
    else if (c && typeof c === 'object') walk((c as El).props.children);
  };
  walk(el);
  return out;
};

describe('the logger tool row', () => {
  const tool = (id: string) => ({ type: 'Pressable', props: { testID: id, accessibilityLabel: id, style: { flex: 1, minHeight: 44 } } }) as El;
  it('History, stopwatch, timer, Notes: four icon-only buttons, none with text', () => {
    const bar = SegmentBar({ name: 'Squat', hasNote: false, onHistory: () => {}, onNotes: () => {}, middle: [tool('stopwatch'), tool('set-timer')] as never }) as unknown as El;
    const buttons = find(bar, (e) => e.type === 'Pressable');
    expect(buttons.map((b) => b.props.testID)).toEqual(['seg-history', 'stopwatch', 'set-timer', 'seg-notes']);
    expect(find(bar, (e) => e.type === 'Text')).toHaveLength(0);
    for (const b of buttons) expect(typeof b.props.accessibilityLabel).toBe('string');
    expect(texts(bar).join('')).not.toMatch(/\d/);
  });
  it('History and Notes share the row equally (flex 1, at least 44 tall) with no fixed width', () => {
    const bar = SegmentBar({ name: 'Squat', hasNote: true, onHistory: () => {}, onNotes: () => {} }) as unknown as El;
    for (const b of find(bar, (e) => e.type === 'Pressable')) {
      const style = (b.props.style as (s: { pressed: boolean }) => unknown[])({ pressed: false }).flat(Infinity) as Record<string, unknown>[];
      const flat = Object.assign({}, ...style.filter(Boolean)) as Record<string, number | undefined>;
      expect(flat.flex).toBe(1);
      expect(flat.width).toBeUndefined();
      expect(flat.minHeight ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('the full-screen timer', () => {
  const view = (extra: object = {}) =>
    BigTimerView({ visible: true, title: 'Stopwatch', time: '1:05', running: true, primaryLabel: 'Pause', onPrimary: () => {}, onClose: () => {}, testID: 'big', ...extra }) as unknown as El;
  it('is a full-screen modal with a large time, a primary button and a close', () => {
    const el = view();
    expect(el.type).toBe('Modal');
    expect(el.props.presentationStyle).toBe('fullScreen');
    expect(BIG_TIME_SIZE).toBeGreaterThanOrEqual(64);
    const time = find(el, (e) => e.props.testID === 'big-time')[0];
    expect(texts(time)).toEqual(['1:05']);
    expect(find(el, (e) => e.props.testID === 'big-primary')).toHaveLength(1);
    expect(find(el, (e) => e.props.testID === 'big-close')[0].props.accessibilityLabel).toBe('Close');
    expect(find(el, (e) => e.props.testID === 'big-reset')).toHaveLength(0);
  });
  it('shows Reset only when given one', () => {
    const el = view({ resetLabel: 'Reset', onReset: () => {} });
    expect(find(el, (e) => e.props.testID === 'big-reset')).toHaveLength(1);
  });
});

describe('tool state', () => {
  it('labels never carry the live time', async () => {
    const { stopwatchToolLabel, timerToolLabel } = await import('./tool-state');
    expect(stopwatchToolLabel(true, 5000)).toBe('Stopwatch, running');
    expect(stopwatchToolLabel(false, 5000)).toBe('Stopwatch, paused');
    expect(stopwatchToolLabel(false, 0)).toBe('Stopwatch, stopped');
    expect(timerToolLabel(false, false)).toBe('Set timer');
    expect(timerToolLabel(true, false)).toBe('Timer, running');
    expect(timerToolLabel(true, true)).toBe("Timer, time's up");
  });
  it('the big view closes for good when the timer stops (Stop or Done), and stays open while it runs', async () => {
    const { bigStaysOpen } = await import('./tool-state');
    expect(bigStaysOpen(true, true)).toBe(true);
    expect(bigStaysOpen(true, false)).toBe(false);
    expect(bigStaysOpen(false, true)).toBe(false);
  });
  it('the timer pill shows the live countdown while running and nothing when idle', async () => {
    const { timerPillText } = await import('./tool-state');
    expect(timerPillText(true, '0:28')).toBe('0:28');
    expect(timerPillText(false, '1:00')).toBeNull();
  });
  it('the full-screen timer offers rest times, and marks the current length', async () => {
    const { BIG_TIMER_PRESETS, selectedBigPreset } = await import('./tool-state');
    expect(BIG_TIMER_PRESETS).toEqual([30, 45, 60, 90, 120, 180]);
    expect(selectedBigPreset(90)).toBe(90);
    expect(selectedBigPreset(75)).toBeNull();
  });
});

describe('full-screen buttons', () => {
  const fire = (el: El, id: string) => (find(el, (e) => e.props.testID === id)[0].props.onPress as () => void)();
  it('Close only closes; Primary and Restart call their own handlers (Close never stops the timer)', () => {
    const calls: string[] = [];
    const el = BigTimerView({ visible: true, title: 'Timer', time: '0:30', running: true, primaryLabel: 'Stop timer', onPrimary: () => calls.push('stop'), resetLabel: 'Restart', onReset: () => calls.push('restart'), onClose: () => calls.push('close'), testID: 'big' }) as unknown as El;
    fire(el, 'big-close');
    expect(calls).toEqual(['close']);
    fire(el, 'big-primary');
    fire(el, 'big-reset');
    expect(calls).toEqual(['close', 'stop', 'restart']);
  });
  it('a time option starts that time (also at "Time\'s up"); no options, none drawn', () => {
    const picked: number[] = [];
    const base = { visible: true, title: 'Timer', time: "Time's up", running: false, primaryLabel: 'Done', onPrimary: () => {}, onClose: () => {}, testID: 'big' };
    const el = BigTimerView({ ...base, presets: { seconds: [30, 60], selected: 60, onPick: (n) => picked.push(n) } });
    (find(el, (e) => e.props.testID === 'big-preset-30')[0].props.onPress as () => void)();
    expect(picked).toEqual([30]);
    expect(find(el, (e) => e.props.testID === 'big-preset-60')[0].props.accessibilityState).toEqual({ selected: true });
    expect(find(BigTimerView(base), (e) => String(e.props.testID).startsWith('big-preset-'))).toHaveLength(0);
  });
});
