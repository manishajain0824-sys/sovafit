import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { historyBack, weekStatBoxes } from './week-stat-boxes';

const week = { workoutsValue: '2/4', planned: 4, extra: 0, prs: 3, streak: 5 };

describe('the three boxes in the You page week card', () => {
  it('shows the same numbers and words as before', () => {
    expect(weekStatBoxes(week).map((b) => [b.big, b.small])).toEqual([
      ['2/4', 'workouts'],
      ['3', 'new PRs'],
      ['5', 'weeks streak'],
    ]);
    expect(weekStatBoxes({ workoutsValue: '0/1', planned: 1, extra: 0, prs: 1, streak: 1 }).map((b) => b.small)).toEqual(['workout', 'new PR', 'week streak']);
    // One planned and one extra is two workouts.
    expect(weekStatBoxes({ ...week, planned: 1, extra: 1 })[0].small).toBe('workouts');
  });

  it('each box opens its page: workouts → History, new PRs → Personal bests, streak → Consistency', () => {
    expect(weekStatBoxes(week).map((b) => b.href)).toEqual([
      { pathname: '/history', params: { from: 'you' } },
      '/progress-detail/bests',
      '/progress-detail/consistency',
    ]);
  });

  it('History opened from You says "Back to You" (from Workouts, as before, "Back to Workouts")', () => {
    expect(historyBack('you')).toEqual({ label: 'Back to You', fallback: '/progress' });
    expect(historyBack(undefined)).toEqual({ label: 'Back to Workouts', fallback: '/workouts' });
    expect(historyBack('anything-else')).toEqual({ label: 'Back to Workouts', fallback: '/workouts' });
    const history = readFileSync(join(__dirname, '../app/(app)/history.tsx'), 'utf8');
    expect(history).toContain('historyBack(from)');
    expect(history).toContain('<BackButton testID="back" accessibilityLabel={backTo.label} fallback={backTo.fallback} />');
  });

  it('VoiceOver reads the number with its words, and says where the button goes', () => {
    expect(weekStatBoxes(week).map((b) => [b.label, b.hint])).toEqual([
      ['2 of 4 workouts', 'Opens History'],
      ['3 new PRs', 'Opens Personal bests'],
      ['5 weeks streak', 'Opens Consistency'],
    ]);
    // A plain count (no plan this week) is read as it stands.
    expect(weekStatBoxes({ ...week, workoutsValue: '2', planned: 0, extra: 2 })[0].label).toBe('2 workouts');
  });

  it('keeps the test ids the boxes had (singular and plural)', () => {
    expect(weekStatBoxes(week).map((b) => b.testID)).toEqual(['progress-stat-workouts', 'progress-stat-new-PRs', 'progress-stat-weeks-streak']);
    expect(weekStatBoxes({ workoutsValue: '1', planned: 0, extra: 1, prs: 1, streak: 1 }).map((b) => b.testID)).toEqual([
      'progress-stat-workout',
      'progress-stat-new-PR',
      'progress-stat-week-streak',
    ]);
  });
});

describe('the You page wires the boxes as buttons', () => {
  const page = readFileSync(join(__dirname, '../app/(app)/(tabs)/progress.tsx'), 'utf8');
  const box = page.slice(page.indexOf('{stats.map('), page.indexOf('testID="progress-week"'));

  it('a fast double tap on a box or a tile opens one page: both go through the app\'s tap guard (usePushOnce)', () => {
    expect(page).toContain("import { usePushOnce } from '@/lib/use-push-once';");
    expect(page).toContain('const push = usePushOnce();');
    expect(page).toContain('onPress={() => push(r.href)}');
    expect(page).not.toContain('router.push(');
  });

  it('each box is a button that pushes its page (Back returns to You) with the usual press effect', () => {
    expect(page).toContain('weekStatBoxes(week)');
    expect(box).toContain('<Pressable');
    expect(box).toContain('onPress={() => push(st.href)}');
    expect(box).toContain('accessibilityRole="button"');
    expect(box).toContain('accessibilityLabel={st.label}');
    expect(box).toContain('accessibilityHint={st.hint}');
    expect(box).toContain('pressed && { opacity: pressedOpacity }');
    expect(box).toContain('testID={st.testID}');
  });

  it('the look at rest is the same: the nested card, its number and its words, nothing added (no chevron)', () => {
    expect(box).toContain('<Card variant="nested"');
    expect(box).toContain("text('bigNumber')");
    expect(box).not.toContain('Chevron');
  });
});
