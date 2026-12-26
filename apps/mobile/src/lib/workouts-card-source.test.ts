import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Painter P7 (owner, 15 Dec 2026). The screens render natively, so this guards their source: the Workouts day card has
// the Today card's info only, and a swapped card's preview never opens the finished summary.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const workouts = read('../app/(app)/(tabs)/workouts.tsx');
const today = read('../app/(app)/(tabs)/today.tsx');
const plan = read('../app/(app)/plan/[id].tsx');

const body = (src: string, from: string) => {
  const start = src.indexOf(from);
  return src.slice(start, src.indexOf('\n  }\n', start));
};

describe('swapped card preview (bug fix)', () => {
  it('previewChosen opens the preview route on Today and Workouts, never openSummary', () => {
    for (const src of [workouts, today]) {
      const fn = body(src, 'function previewChosen');
      expect(fn).toContain('chosenPreviewRoute(');
      expect(fn).not.toContain('openSummary');
    }
  });

  it('the preview Starts a past source as a swap, and View summary stays its own button', () => {
    expect(plan).toContain("source === 'past'");
    expect(plan).toContain("sourceKind: 'past'");
    expect(plan).toContain('testID="plan-view-log"');
  });
});

describe('Workouts day card = Today card info', () => {
  it('has no muscle chips, no exercise thumbs and no swapped chip or line', () => {
    const card = workouts.slice(workouts.indexOf('function DayCard('), workouts.indexOf('function ExtraDayCard('));
    for (const gone of ['muscleTags', 'ExerciseThumb', 'day-pictures-', 'Muscles:', 'Still in your plan', 'swapped-line-', '>Swapped<']) {
      expect(card).not.toContain(gone);
    }
    expect(workouts).not.toContain('muscleTags');
  });

  it('keeps Swap, Preview and the Start / Resume buttons with their test ids', () => {
    for (const keep of ['swap-${workout.doc.id}', 'preview-${workout.doc.id}', 'start-${workout.doc.id}', 'view-log-${workout.doc.id}']) {
      expect(workouts).toContain(keep);
    }
  });
});

describe('finished workout: the small card with its photo (MJ, 24 Dec 2026)', () => {
  const card = workouts.slice(workouts.indexOf('function DayCard('), workouts.indexOf('function ExtraDayCard('));
  const from = card.indexOf("if (status?.kind === 'done')");
  const done = card.slice(from, card.indexOf('\n  }\n', from));

  it('has the same photo as before it was finished; useCardPhoto alone decides on the plain card', () => {
    expect(card).toContain('const photo = useCardPhoto(photoIn);');
    expect(done).toContain('<CardPhoto photo={photo} testID={`day-photo-${workout.doc.id}`} />');
    expect(done).toContain('p && styles.photoCard');
    expect(done).toContain('p && styles.photoEdge');
  });

  it('puts every word and both buttons in the on-photo colours, the name kept to the left', () => {
    expect(done).toContain('p && [styles.onPhotoHeading, styles.photoLine]');
    expect(done).toContain('p && [styles.onPhotoTitle, styles.photoName]');
    expect(done).toContain('p && [styles.onPhotoDone, styles.photoLine]');
    expect(done.match(/<Button onPhoto=\{p\} variant="secondary"/g)).toHaveLength(2);
    expect(workouts).toContain('photoName: { maxWidth: `${PHOTO_TITLE_EDGE * 100}%` }');
    expect(workouts).toContain('photoLine: { maxWidth: `${PHOTO_TEXT_EDGE * 100}%` }');
  });

  it('stays the small card: same padding and gap, no counts, no Swap, no large title', () => {
    expect(done).toContain('{ padding: space[3], gap: space[2] }');
    for (const gone of ['meta', 'SwapButton', 'screenTitle', 'elevated']) expect(done).not.toContain(gone);
  });
});

describe('the heading over a photo is two short lines (MJ, 24 Dec 2026)', () => {
  it('on both planned cards, kept to the left; the plain card and the "Not on the plan" card keep the one line', () => {
    const split = workouts.indexOf('function ExtraDayCard(');
    const card = workouts.slice(workouts.indexOf('function DayCard('), split);
    const extra = workouts.slice(split);
    expect(card).toContain('const onPhotoLines = p ? eyebrowOnPhoto(heading) : null;');
    expect(card.match(/accessibilityLabel=\{onPhotoLines\?\.spoken\}/g)).toHaveLength(2);
    expect(card.match(/p && \[styles\.onPhotoHeading, styles\.photoLine\]\]\}>\{onPhotoLines\?\.shown \?\? heading\}/g)).toHaveLength(2);
    expect(extra).not.toContain('eyebrowOnPhoto');
    expect(extra).toContain('p && styles.onPhotoHeading]}>{heading}');
  });
});

describe('preview with History', () => {
  it('has the History pill, the hero card and the Planned label', () => {
    expect(plan).toContain('testID="plan-history"');
    expect(plan).toContain('testID="plan-hero"');
    expect(plan).toContain('<SectionLabel>Planned</SectionLabel>');
  });
});
