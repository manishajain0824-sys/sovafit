import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// P19 (painter G7): the coach Home, Activity, Schedule, log shell, Help and Profile take every colour, shadow and edge from the
// themed tokens (never a hex by hand), so Light and Dark follow the palette. These read the CSS of the restyled pages.
const app = join(__dirname, '..');
const FILES = [
  '(coach-shell)/home/v2/v2.module.css',
  '(coach-shell)/home/home.module.css',
  '(coach-shell)/activity/activity.module.css',
  '(coach-shell)/schedule/schedule.module.css',
  '(coach-shell)/log-shell/log.module.css',
  '(coach)/help/help.module.css',
  '(coach)/profile/profile.module.css',
  '(coach)/assessments/assessments.module.css',
];
const read = (f: string) => readFileSync(join(app, f), 'utf8');

describe('painter G7 pages', () => {
  it.each(FILES)('%s has no hex or rgb colours', (f) => {
    expect(read(f)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });

  it('Schedule rows and Training now cards carry the curved primary line and an opaque card fill under the wash', () => {
    for (const f of ['(coach-shell)/schedule/schedule.module.css', '(coach-shell)/home/home.module.css']) {
      const css = read(f);
      expect(css).toContain('border-left: 3.5px solid var(--ct-accent-small-line)');
      expect(css).toContain('linear-gradient(90deg, var(--ct-accent-small-from), var(--ct-accent-small-to) 62%), var(--ct-card)');
    }
  });

  it('Client overview tiles are small cards: bottom line and upward wash', () => {
    const css = read('(coach-shell)/home/v2/v2.module.css');
    expect(css).toContain('linear-gradient(0deg, var(--ct-tile-wash-from), var(--ct-tile-wash-to) 55%), var(--ct-card)');
    expect(css).toContain('border-bottom: 3.5px solid var(--ct-accent-small-line)');
  });

  it('Activity day groups, Help how-tos and Profile cards are L1 cards (edge hairline and sh-md)', () => {
    for (const f of ['(coach-shell)/activity/activity.module.css', '(coach)/help/help.module.css', '(coach)/profile/profile.module.css']) {
      const css = read(f);
      expect(css).toContain('border: 1px solid var(--ct-card-edge)');
      expect(css).toContain('box-shadow: var(--ct-shadow-md), inset 0 1px 0 var(--ct-card-highlight)');
    }
  });

  it('every page is on the mountain', () => {
    for (const f of ['(coach-shell)/home/v2/home-v2.tsx', '(coach-shell)/activity/activity-view.tsx', '(coach-shell)/schedule/schedule-view.tsx', '(coach-shell)/log-shell/log-shell.tsx', '(coach)/help/page.tsx', '(coach)/profile/page.tsx']) {
      expect(read(f)).toContain('<MountainPage>');
    }
  });
});
