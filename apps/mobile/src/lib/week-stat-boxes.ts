// The three boxes in the You page's "This week" card (workouts, new PRs, streak). Each opens the page that shows the
// same number in full (MJ, 26 Dec): workouts → History, new PRs → Personal bests, the streak → Consistency. The
// numbers themselves come from the shared week summary; this only says how a box reads and where it goes.
import type { Href } from 'expo-router';

export type WeekStatBox = {
  big: string;
  small: string;
  href: Href;
  testID: string;
  /** VoiceOver: the number with its words ("2 of 4 workouts"). */
  label: string;
  /** VoiceOver: where the button goes, the page's own title. */
  hint: string;
};

type WeekNumbers = { workoutsValue: string; planned: number; extra: number; prs: number; streak: number };

export function weekStatBoxes(week: WeekNumbers): WeekStatBox[] {
  const box = (big: string, small: string, href: Href, page: string, spoken = big): WeekStatBox => ({
    big,
    small,
    href,
    testID: `progress-stat-${small.replace(/ /g, '-')}`,
    label: `${spoken} ${small}`,
    hint: `Opens ${page}`,
  });
  return [
    // "2/4" is read as "2 of 4" (VoiceOver says "two slash four" otherwise).
    box(
      week.workoutsValue,
      week.planned + week.extra === 1 ? 'workout' : 'workouts',
      { pathname: '/history', params: { from: 'you' } },
      'History',
      week.workoutsValue.replace('/', ' of '),
    ),
    box(String(week.prs), week.prs === 1 ? 'new PR' : 'new PRs', '/progress-detail/bests', 'Personal bests'),
    box(String(week.streak), week.streak === 1 ? 'week streak' : 'weeks streak', '/progress-detail/consistency', 'Consistency'),
  ];
}

/**
 * History's Back button: it goes back to the screen it was opened from, so VoiceOver names that one. Opened from the
 * You page's workouts box (`from=you`) it says "Back to You"; from the Workouts tab, as before, "Back to Workouts".
 */
export function historyBack(from: string | undefined): { label: string; fallback: Href } {
  return from === 'you' ? { label: 'Back to You', fallback: '/progress' } : { label: 'Back to Workouts', fallback: '/workouts' };
}
