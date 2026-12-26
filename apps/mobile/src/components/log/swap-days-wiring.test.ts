import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// There is no renderer in these tests: what holds the page still while a day is lifted is checked in the source. The
// gesture itself is day-drag.test.ts, the trade day-trade.test.ts, the rules day-swap-logic.test.ts.
const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const sheet = read('components/log/swap-sheet.tsx');
const rows = read('components/log/swap-days.tsx');
const workouts = read('app/(app)/(tabs)/workouts.tsx');
const today = read('app/(app)/(tabs)/today.tsx');

describe('dragging a day on the Swap page', () => {
  it('neither scrolls nor closes while a day is lifted', () => {
    expect(sheet).toContain('scrollEnabled={!dayDrag.lifted}');
    expect(sheet).toContain("dragToDismiss={dirty || dayDrag.lifted ? false : 'handle'}");
  });
  it('is not the iOS page sheet: its own swipe-to-close takes a downward drag away', () => {
    expect(sheet).not.toMatch(/presentationStyle=|allowSwipeDismissal=/);
  });
  it('ends the drag when the page closes, and checks it when the days are read again', () => {
    expect(rows).toContain('if (!open) cancel();');
    expect(rows).toContain('useEffect(refresh, [checkOn, refresh]);');
  });
  it('shares one gesture and one trade with the week strip', () => {
    for (const src of [rows, workouts]) {
      expect(src).toContain('useDayDrag({');
      expect(src).not.toContain('PanResponder.create');
    }
    for (const src of [today, workouts]) {
      expect(src).toContain('useDayTrade()');
      expect(src).toContain('dayTrade={{');
      expect(src).not.toContain('swapWorkoutDays');
    }
  });
  it('slides back without moving when Reduce Motion is on', () => {
    expect(rows).toContain('if (reduceMotion) return offset.setValue({ x: 0, y: 0 });');
  });
  it('stays open after a swap, with its own small Undo; closing takes the Undo away, and Today never shows one', () => {
    for (const src of [today, workouts]) {
      expect(src).not.toContain('if (ok) setSheet(null)');
      expect(src).toContain('if (sheetOpen.current) swapMade();');
      expect(src).toContain('onClose={closeSwap}');
    }
    expect(workouts).toContain('dayUndo && sheet === null ?');
    expect(today).not.toMatch(/<UndoBar/);
  });
  it('a tap on a coach\u2019s workout only selects; the button swaps, and the page stays open with Done and Undo', () => {
    // Selecting: the row picks while swapping and starts only when not swapping.
    expect(sheet).toContain("swapping ? pickWorkout({ kind: 'coach', id: c.plan.id, name: c.plan.name, plan: c.plan }) : onCoachPlan(c.plan)");
    // A screen reader hears what the tap does, and which row is picked.
    expect(sheet).toContain("accessibilityHint={swapping ? 'Selects your coach’s workout' : 'Starts your coach’s workout as written'}");
    expect(sheet).toContain("disabled: locked, selected: swapping && chosen?.kind === 'coach' && chosen.id === c.plan.id }}");
    // The button shows for coach rows and swaps with the plan.
    expect(sheet).toContain('swapConfirmShown({ swapping, picks: picks.length');
    expect(sheet).toContain("else if (chosen.kind === 'coach') {\n      if (chosen.plan) onCoachPlan(chosen.plan);");
    // The swap goes through the one place that counts it and keeps the page open (Done and Undo follow from swaps > 0).
    for (const src of [today, workouts]) {
      expect(src).toContain("return choose({ kind: 'coach', id: plan.id });");
      expect(src).toContain('if (sheetOpen.current) swapMade();');
    }
    expect(sheet).toContain('{footer.done && lastUndo ? (');
  });
  it('does not close the page on the second tap of a double tap', () => {
    expect(sheet).toContain('if (swaps > 0) swappedAt.current = Date.now();');
    expect(sheet).toContain('Date.now() - swappedAt.current < DOUBLE_TAP_MS ? undefined : close()');
  });
  it('says "Swapping" on today only before the first swap (drawing v7)', () => {
    expect(sheet).toContain('swapped={swaps > 0}');
    expect(rows).toContain('{d.swapping && !swapped ? <Text');
  });
  it('offers a pickable day as a radio choice, other raised days as text, both with the drag as actions', () => {
    expect(rows).toContain("accessibilityRole={canPick ? 'radio' : 'text'}");
    expect(rows).toContain('accessibilityActions={');
  });
  it('says the last swap under Done, with a small Undo and no bar or timer, until a new pick', () => {
    expect(sheet).not.toContain('UndoBar');
    expect(sheet).toContain('{footer.done && lastUndo ? (');
    expect(sheet.indexOf('testID="swap-confirm"')).toBeLessThan(sheet.indexOf('testID="swap-undo-line"'));
    expect(sheet).toMatch(/const pickWorkout = [\s\S]{0,200}lastUndo\?\.dismiss\(\)/);
    for (const src of [today, workouts]) expect(src).toContain('keepUndo: true');
    expect(read('lib/use-workout-swap.ts')).not.toContain('setTimeout');
  });
  it('reads the days again after every answer, and today with them; picks wait while the days are unknown', () => {
    expect(sheet).not.toContain('if (result?.ok) week.reload();');
    expect(sheet).toContain('if (unknown) return;\n    week.reload();');
    expect(sheet).toContain('const locked = starting !== null || trading || daysUnknown ||');
    expect(read('lib/use-swap-week.ts')).toMatch(/async function read\(\)[\s\S]{0,60}localToday\(\)/);
  });
  it('hands the trade what the page shows, today’s pick and a way to store it again', () => {
    for (const src of [today, workouts]) {
      expect(src).toContain('picks: Object.values(planned)');
      expect(src).toContain('restore: swapState.restore');
    }
  });
  it('keeps the bottom button still when the Undo line comes or goes: one room for both, which never shrinks', () => {
    expect(sheet).toContain('minHeight: Math.max(swapLineHeight(window.fontScale), tallestLine)');
    const slot = sheet.indexOf('testID="swap-footer-line"');
    expect(slot).toBeGreaterThan(sheet.indexOf('testID="swap-confirm"'));
    expect(slot).toBeLessThan(sheet.indexOf('{footer.done && lastUndo ? ('));
    expect(slot).toBeLessThan(sheet.indexOf('testID="swap-coach-sees"'));
    expect(sheet).toContain('testID="swap-undo-message" numberOfLines={2}');
    expect(sheet).toContain('setTallestLine((was) => Math.max(was, height))');
  });
  it('keeps the X in view at large text only', () => {
    expect(sheet).toContain('const headerStays = window.fontScale > 1.3;');
    expect(sheet.indexOf('{headerStays ? <View')).toBeGreaterThan(0);
    expect(sheet.indexOf('{headerStays ? <View')).toBeLessThan(sheet.indexOf('ref={scrollRef}'));
    expect(sheet).toContain('{headerStays ? null : header}');
  });
  it('leaves the days on the page alone when Undo only stores a pick', () => {
    expect(sheet).toContain('if (opening.current === mine && !undo?.daysBack && atOnce !== traded) week.move(a, b);');
    expect(sheet).toContain('if (atOnce && !undo?.daysBack) week.move(a, b);');
  });
  it('shows "Add a Different Workout" once the week has loaded, or couldn’t be', () => {
    expect(workouts).toContain('const weekSettled = shown !== null || (error !== null && !loading);');
    expect(workouts).toContain("{weekSettled && addPlace === 'pill' ? (");
  });
  it('gives the week strip’s Undo the same guarantees: the days as traded, the picks and a way to store them', () => {
    const strip = workouts.slice(workouts.indexOf('async function tradeDays('), workouts.indexOf('const dayWorkouts ='));
    expect(strip).toContain('undo: undoing ? dayUndo : null');
    expect(strip).toContain('picks: Object.values(planned)');
    expect(strip).toContain('restore: swapState.restore');
    expect(strip).not.toContain('keepUndo');
  });
  it('starts a failed Undo’s time on the week strip when its pop-up closes, by button, back or outside tap, or on leaving the tab', () => {
    expect(workouts).toContain("[{ text: 'OK', onPress: startUndoTimer }], { cancelable: true, onDismiss: startUndoTimer }");
    expect(workouts).toContain('useFocusEffect(useCallback(() => startUndoTimer, [startUndoTimer]));');
  });
});
