import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { programAnalytics, type WorkoutDoc } from '@caltracker/shared';
import { ProgramOverview, fmtSets, setsLine } from './program-overview';

const set = (setType: 'normal' | 'warmup') => ({ id: crypto.randomUUID(), setType }) as unknown as WorkoutDoc['blocks'][number]['exercises'][number]['sets'][number];
const ex = (id: string, sets: ReturnType<typeof set>[]) =>
  ({ exerciseId: id, exerciseName: id, trackingType: 'weight_reps', sets }) as unknown as WorkoutDoc['blocks'][number]['exercises'][number];
const doc = (exs: ReturnType<typeof ex>[]) =>
  ({
    id: 'w1',
    name: 'Push',
    sections: [],
    blocks: exs.map((e, i) => ({ id: `b${i}`, sectionId: null, kind: 'single', exercises: [e] })),
  }) as unknown as WorkoutDoc;

const muscles: Record<string, { primary: string[]; secondary: string[] }> = {
  bench: { primary: ['chest'], secondary: ['triceps'] },
  squat: { primary: ['quadriceps'], secondary: [] },
};

function render(docs: WorkoutDoc[], scope: 'picked' | 'week' = 'picked', label = 'Picked workouts') {
  const analytics = programAnalytics({ scope, docs: docs.map((d) => ({ doc: d, occurrences: 1 })), exerciseMuscles: muscles });
  return renderToStaticMarkup(<ProgramOverview analytics={analytics} scopeLabel={label} />);
}

/** Number of drawn arcs in the ring (the track is always there). */
const html2 = (html: string) => (html.match(/data-arc=/g) ?? []).length;

describe('ProgramOverview full program', () => {
  it('labels only the volume as an average; the tiles and ring are program totals', () => {
    const d = doc([ex('bench', [set('normal'), set('normal'), set('normal')])]);
    const analytics = programAnalytics({ scope: 'full', docs: [{ doc: d, occurrences: 4 }], exerciseMuscles: muscles, weeks: 4 });
    const html = renderToStaticMarkup(<ProgramOverview analytics={analytics} scopeLabel="Full program, 4 weeks" />);
    expect(html).toContain('Weekly Volume (average per week)');
    expect(html).toMatch(/data-testid="ov-sets">12</);
    expect(html).not.toContain('sets per week');
    expect(html).not.toContain('(average)');
  });
});

describe('ProgramOverview', () => {
  it('shows the tiles, scope chip, primary-only volume with all sets, and the ring', () => {
    const html = render([doc([ex('bench', [set('warmup'), set('normal'), set('normal')]), ex('squat', [set('normal')])])], 'week', 'Week 3 of 12');
    expect(html).toContain('Week 3 of 12');
    expect(html).toMatch(/data-testid="ov-workouts">1</);
    expect(html).toMatch(/data-testid="ov-exercises">2</);
    expect(html).toMatch(/data-testid="ov-sets">4</);
    // Chest: 3 sets (the warm-up counts), 2 working. Triceps is secondary only: no volume row.
    expect(html).toMatch(/data-testid="vol-chest"[\s\S]*?>3<\/span>/);
    expect(html).toContain('3 sets, 2 working, 1 warm-up or other');
    expect(html).not.toContain('vol-triceps');
    expect(html).toMatch(/data-testid="ov-ring-working">3</);
    expect(html).toMatch(/data-testid="ov-ring-other">1</);
    expect(html).toContain('Warm-up, cool-down, cardio');
    expect(html).not.toContain('Warm-up, cool-down, cardio</p>');
  });

  it('closes the ring: working and the rest are two arcs, and the second line is hidden when all sets are working', () => {
    const split = render([doc([ex('bench', [set('warmup'), set('normal')])])]);
    expect(html2(split)).toBe(2);
    const allWorking = render([doc([ex('bench', [set('normal'), set('normal')])])]);
    expect(html2(allWorking)).toBe(1);
    expect(allWorking).not.toContain('ov-ring-other');
    expect(allWorking).not.toContain('Warm-up, cool-down, cardio');
  });

  it('shows an empty track and "0 sets" when there are no sets', () => {
    const html = render([doc([])]);
    expect(html).toMatch(/data-testid="ov-ring-total">0</);
    expect(html2(html)).toBe(0);
    expect(html).not.toContain('ov-ring-other');
  });

  it('collapses to "+N more" past six groups', () => {
    const all = ['chest', 'lats', 'shoulders', 'traps', 'biceps', 'triceps', 'forearms', 'glutes'];
    const m = Object.fromEntries(all.map((g) => [g, { primary: [g], secondary: [] }]));
    const d = doc(all.map((g) => ex(g, [set('normal')])));
    const analytics = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: m });
    const html = renderToStaticMarkup(<ProgramOverview analytics={analytics} scopeLabel="Picked workouts" />);
    expect(html.match(/data-testid="vol-/g)).toHaveLength(6);
    expect(html).toContain('+2 more');
  });

  it('says so when no muscle group has sets', () => {
    expect(render([doc([])])).toContain('No sets on a muscle group yet.');
  });

  it('formats sets as whole numbers or one decimal (full-program averages)', () => {
    expect(fmtSets(6)).toBe('6');
    expect(fmtSets(4.5)).toBe('4.5');
    expect(setsLine({ total: 57, working: 48, warmUp: 9, nonResistance: 0 })).toBe('57 sets · 48 working');
  });
});

describe('Program Overview ring, the look of the drawing', () => {
  const css = readFileSync(join(__dirname, 'program-overview.module.css'), 'utf8');
  it('the total is the big serif number, with "sets" small under it', () => {
    expect(css).toMatch(/\.ringText strong \{ font-family: var\(--ct-font-serif\)[^}]*font-size: 24px; font-weight: 700;/);
    expect(css).toContain('.ringText span { font-size: 13px; }');
  });
  it('each dot sits on the first line of its text, and the divider runs the full width of the card', () => {
    expect(css).toMatch(/\.splitItem \.keyWorking, \.splitItem \.keyOther \{ align-self: flex-start;/);
    expect(css).toMatch(/\.ringRow \{ flex: 1 1 100%;/);
  });
});
