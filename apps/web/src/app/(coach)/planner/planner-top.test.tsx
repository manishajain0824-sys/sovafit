import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PlannerTop } from './planner-top';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const programs = [{ id: 'p1', name: 'Back In Business', weeks: 4 }];
const base = {
  programs,
  program: programs[0]!,
  week: 1,
  scope: 'week' as const,
  workoutCount: 5,
  pickedIds: [] as string[],
  addWorkout: <input aria-label="Add a workout" />,
  onGo: () => {},
  onJump: () => {},
};
const html = (over: Partial<Parameters<typeof PlannerTop>[0]>) => renderToStaticMarkup(<PlannerTop mode="program" {...base} {...over} />);

/** The opening tag of the button with this label. */
const tag = (h: string, label: string) => h.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))![0];

describe('PlannerTop, Program', () => {
  const h = html({});
  it('puts Picked | Program first, then one hero card', () => {
    expect(h.indexOf('>Picked<')).toBeLessThan(h.indexOf('card-hero'));
    expect(h).toContain('aria-current="page"');
  });
  it('has the program label, back link, select, week row and analytics switch', () => {
    for (const t of ['Program</label>', 'Back to program', 'Back In Business', 'Week 1 of 4', '5 workouts', 'Analytics for', 'Jump to analytics', 'This Week', 'Full Program']) expect(h).toContain(t);
    expect(h).toContain('aria-label="Analytics scope"');
    expect(h).toContain('href="/programs/p1?week=1"');
  });
  it('dims the previous arrow in week 1 and the next arrow in the last week', () => {
    expect(tag(h, 'Previous week')).toContain('aria-disabled="true"');
    expect(tag(h, 'Next week')).not.toContain('aria-disabled');
    expect(tag(html({ week: 4 }), 'Next week')).toContain('aria-disabled="true"');
  });
  it('shows the 25% ring', () => {
    expect(h).toContain('25%');
  });
});

describe('PlannerTop, Picked', () => {
  it('shows Compare, the picked count, the search box and Jump to analytics, with no scope switch', () => {
    const h = html({ mode: 'picked', program: null, workoutCount: 3, pickedIds: ['a', 'b', 'c'] });
    for (const t of ['Compare', 'Clear all', 'Picked workouts', '3 workouts', 'Add a workout', 'Analytics', 'Jump to analytics']) expect(h).toContain(t);
    expect(h).not.toContain('Analytics scope');
    expect(h).not.toContain('This Week');
  });
  it('hides Clear all without picks', () => {
    expect(html({ mode: 'picked', program: null, workoutCount: 0 })).not.toContain('Clear all');
  });
});

describe('PlannerTop, no program', () => {
  it('shows only the label and the select', () => {
    const h = html({ program: null });
    expect(h).toContain('Pick a program…');
    for (const t of ['Back to program', 'Week 1', 'Jump to analytics', 'This Week']) expect(h).not.toContain(t);
  });

  it('the look of the drawing: links in the accent colour, a larger serif title, a magnifier in the search box', () => {
    const css = readFileSync(join(__dirname, 'planner.module.css'), 'utf8');
    const view = readFileSync(join(__dirname, 'planner-view.tsx'), 'utf8');
    expect(css).toMatch(/\.heroLink, \.heroLinkButton \{[^}]*color: var\(--ct-copper-text\);/);
    expect(css).toMatch(/\.pickedTitle \{[^}]*font-family: var\(--ct-font-serif\)[^}]*font-size: 20px;/);
    expect(html({ mode: 'picked', pickedIds: ['a', 'b', 'c'], workoutCount: 3, program: null })).toContain('Picked workouts');
    // Only the top card's box has the magnifier; a day card's own "Add a workout" stays as it was.
    expect(view.match(/^ {12}icon$/gm)).toHaveLength(1);
    expect(view).toContain('className={cx(styles.search, icon && styles.searchIcon)}');
  });

  it('wide screens: two halves with a divider, nothing stretched; the select shows the drawn chevron', () => {
    const css = readFileSync(join(__dirname, 'planner.module.css'), 'utf8');
    // Program with a program picked has the analytics half beside it; Picked keeps its divider; no program has one half only.
    expect(html({}).match(/<hr/g)).toHaveLength(1);
    expect(html({ mode: 'picked', program: null, workoutCount: 3, pickedIds: ['a'] }).match(/<hr/g)).toHaveLength(1);
    expect(html({ program: null })).not.toContain('<hr');
    // Picked has no switch, so no two halves: one column, at most 640 px wide where the halves would start.
    expect(html({})).toContain('heroSplit');
    expect(html({ mode: 'picked', program: null, workoutCount: 3, pickedIds: ['a'] })).not.toContain('heroSplit');
    expect(html({ mode: 'picked', program: null, workoutCount: 3, pickedIds: ['a'] })).toContain('heroNarrow');
    expect(css).toMatch(/@media \(min-width: 900px\) \{[^@]*\n {2}\.heroNarrow \{ max-width: 640px; \}\n\}/);
    expect(html({})).toContain('M6 9l6 6 6-6');
    expect(css).toMatch(/@media \(min-width: 900px\) \{\s*\.heroSplit \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 1px minmax\(0, 1fr\);/);
    expect(css).toMatch(/@media \(min-width: 600px\) \{\s*\.modeSeg \{ display: inline-flex; width: auto;/);
    expect(css).toContain('.scopeSeg { display: flex; width: 100%; max-width: 360px; }');
    expect(css).toContain('.selectWrap .select { background-image: none; }');
  });
});
