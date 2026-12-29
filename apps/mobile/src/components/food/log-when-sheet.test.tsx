import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags and state is a fixed value.
let calendarOpen = false;
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useState: (v: unknown) => [typeof v === 'boolean' ? calendarOpen : v, () => undefined] }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/lib/food-logic', () => import('../../lib/food-logic'));
vi.mock('@/lib/log-meal-logic', () => import('../../lib/log-meal-logic'));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, contentMaxWidth: 600, sheetFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ bigLabel: () => ({}) }) }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { title: {}, overline: {} } }));
vi.mock('./food-ui', () => ({ FoodChip: 'FoodChip' }));
vi.mock('./icons', () => ({ CalendarIcon: 'CalendarIcon', CaretIcon: 'CaretIcon' }));

const { LogWhenSheet, LogWhenTitle } = await import('./log-when-sheet');
const { whenFor } = await import('@/lib/food-logic');

type P = { style?: unknown; sheetStyle?: unknown; alwaysBounceVertical?: boolean; testID?: string; accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: { selected?: boolean; expanded?: boolean }; accessibilityViewIsModal?: boolean; visible?: boolean; dragToDismiss?: boolean | 'handle'; sheetTestID?: string; scrimTestID?: string; bottomPad?: object; onClose?: () => void; label?: string; onPress?: () => void; children?: unknown };
type El = { type: unknown; props: P };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    if (typeof (n as El).type !== 'function') out.push(n as El);
    // A small function component (DayButton) renders to its own tree.
    const t = (n as El).type;
    walk(typeof t === 'function' ? (t as (p: P) => unknown)((n as El).props) : (n as El).props.children, out);
  }
  return out;
};

const today = '2026-12-19';
const now = new Date(2026, 11, 19, 10, 0);
const when = whenFor('Dinner', '2026-12-18', now);
const sheet = (onChange = vi.fn(), onClose = vi.fn()) => walk(LogWhenSheet({ visible: true, when, today, onChange, onClose }));

describe('LogWhenSheet', () => {
  it('is the shared sheet: slides up, and a pull on its handle or a tap outside closes it without changing anything', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    const shell = sheet(onChange, onClose).find((e) => e.type === 'BottomSheet');
    expect(shell?.props).toMatchObject({ visible: true, dragToDismiss: 'handle', sheetTestID: 'when-sheet', scrimTestID: 'when-backdrop', bottomPad: { extra: 16 } });
    shell?.props.onClose?.();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  // Largest text on a small phone: the rows are taller than the screen. They scroll, as in the other sheets
  // (recipe-pickers.tsx); the sheet stops short of the top and Done stays in view.
  it('scrolls its Day and Meal rows when they do not fit, with Done outside the scroll and the pull still on the handle', () => {
    calendarOpen = true;
    const els = sheet();
    calendarOpen = false;
    const shell = els.find((e) => e.type === 'BottomSheet');
    expect(shell?.props.dragToDismiss).toBe('handle');
    expect(shell?.props.sheetStyle).toMatchObject({ maxHeight: '90%' });
    const scroll = els.find((e) => e.type === 'ScrollView');
    // It takes only the room its rows need (nothing changes when everything fits) and gives way when they do not.
    expect(scroll?.props.style).toMatchObject({ flexGrow: 0, flexShrink: 1 });
    expect(scroll?.props.alwaysBounceVertical).toBe(false);
    const inside = walk(scroll?.props.children).map((e) => e.props.testID ?? e.props.accessibilityLabel);
    expect(inside).toEqual(expect.arrayContaining(['Day', 'when-day-2026-12-19', 'when-calendar', 'when-calendar-days', 'Meal', 'when-type-Dinner']));
    expect(inside).not.toContain('when-done');
    expect(els.filter((e) => e.props.testID === 'when-done')).toHaveLength(1);
    // The column around them may shrink too, or the scroll would never get less room than its rows.
    const column = els.find((e) => e.type === 'View' && walk(e.props.children).some((c) => c.type === 'ScrollView') && walk(e.props.children).some((c) => c.props.testID === 'when-done'));
    expect(column?.props.style).toMatchObject({ flexShrink: 1 });
  });

  it('shows four days and marks the chosen one (Yesterday) and meal (Dinner)', () => {
    const els = sheet();
    const days = els.filter((e) => /^when-day-/.test(e.props.testID ?? ''));
    expect(days.map((e) => e.props.testID)).toEqual(['when-day-2026-12-19', 'when-day-2026-12-18', 'when-day-2026-12-17', 'when-day-2026-12-16']);
    expect(days.filter((e) => e.props.accessibilityState?.selected).map((e) => e.props.accessibilityLabel)).toEqual(['Yesterday, Fri 18']);
    expect(els.filter((e) => e.type === 'FoodChip' && e.props.accessibilityState === undefined && e.props.label === 'Dinner')).toHaveLength(1);
  });

  it('a day button changes the day only; Done closes', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    const els = sheet(onChange, onClose);
    els.find((e) => e.props.testID === 'when-day-2026-12-17')?.props.onPress?.();
    expect(onChange).toHaveBeenCalledWith(whenFor('Dinner', '2026-12-17', now));
    els.find((e) => e.props.testID === 'when-done')?.props.onPress?.();
    expect(onClose).toHaveBeenCalled();
  });

  it('the calendar button is a toggle (expanded), with an icon not an emoji, and opens the rest of the week', () => {
    calendarOpen = false;
    const closed = sheet();
    const cal = closed.find((e) => e.props.testID === 'when-calendar');
    expect(cal?.props.accessibilityState).toEqual({ expanded: false });
    expect(closed.some((e) => e.type === 'CalendarIcon')).toBe(true);
    expect(closed.find((e) => e.props.testID === 'when-calendar-days')).toBeUndefined();
    calendarOpen = true;
    const open = sheet();
    expect(open.find((e) => e.props.testID === 'when-calendar')?.props.accessibilityState).toEqual({ expanded: true });
    expect(open.filter((e) => e.type === 'FoodChip' && /^when-day-/.test(e.props.testID ?? '')).map((e) => e.props.testID)).toEqual(['when-day-2026-12-15', 'when-day-2026-12-14', 'when-day-2026-12-13']);
    calendarOpen = false;
  });
});

describe('LogWhenTitle', () => {
  it('is a heading with a button inside that names the choice', () => {
    const els = walk(LogWhenTitle({ when, today, onChange: () => undefined }));
    expect(els.some((e) => e.props.accessibilityRole === 'header')).toBe(true);
    expect(els.find((e) => e.props.testID === 'add-meal-when')?.props.accessibilityLabel).toBe('Log meal for Dinner · Yesterday. Change day or meal');
  });
});
