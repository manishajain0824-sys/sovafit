import { shareSummaryView, type CommunityCard } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { GALLERY_GAP, SHADOW_ROOM, galleryPlan, heightCurve, listWasCut, opensInCard, roomCurve, seeAllExercises, withPageHeight } from './post-gallery';

/** What Animated's interpolate does with the curve, clamped at both ends. */
const at = (c: NonNullable<ReturnType<typeof heightCurve>>, x: number) => {
  const { inputRange: i, outputRange: o } = c;
  if (x <= i[0]) return o[0];
  for (let k = 1; k < i.length; k++) if (x <= i[k]) return o[k - 1] + ((o[k] - o[k - 1]) * (x - i[k - 1])) / (i[k] - i[k - 1]);
  return o[o.length - 1];
};

describe('the gallery height while swiping', () => {
  const c = heightCurve([222, 427, 261], 376)!;
  it('is each page’s own height when it rests there', () => {
    expect([0, 376, 752].map((x) => at(c, x))).toEqual([222, 427, 261]);
  });
  it('follows the finger with no jump, both ways', () => {
    expect(at(c, 188)).toBeCloseTo((222 + 427) / 2);
    let worst = 0;
    for (let x = 0; x < 752; x++) worst = Math.max(worst, Math.abs(at(c, x + 1) - at(c, x)));
    expect(worst).toBeLessThan(0.6); // points of height per point of finger
  });
  it('waits until every page is measured; one page still works', () => {
    expect(heightCurve([222, 0], 376)).toBeNull();
    expect(heightCurve([], 376)).toBeNull();
    expect(heightCurve([222], 0)).toBeNull();
    expect(heightCurve([222], 376)).toEqual({ inputRange: [0, 376], outputRange: [222, 222] });
  });
});

describe('measuring the pages', () => {
  it('fills in one page at a time and ignores a change under half a point', () => {
    const a = withPageHeight([], 1, 2, 427);
    expect(a).toEqual([0, 427]);
    const b = withPageHeight(a, 0, 2, 222);
    expect(b).toEqual([222, 427]);
    expect(withPageHeight(b, 0, 2, 222.3)).toBe(b);
    expect(withPageHeight(b, 5, 2, 100)).toBe(b);
  });
  it('drops or adds pages when a post changes', () => {
    expect(withPageHeight([222, 427, 261], 0, 2, 222)).toEqual([222, 427]);
  });
});

it('names the row by the number of exercises', () => {
  expect(seeAllExercises(8, false)).toBe('See all 8 exercises');
  expect(seeAllExercises(1, false)).toBe('See 1 exercise');
});

it('gives a cut list no number, and knows one by the summary counting more exercises than it has', () => {
  expect(seeAllExercises(8, true)).toBe('See exercises');
  expect(seeAllExercises(1, true)).toBe('See exercises');
  expect(listWasCut(8, { total: 11 })).toBe(true);
  expect(listWasCut(11, { total: 11 })).toBe(false);
  expect(listWasCut(0, null)).toBe(false);
});

it('decides a cut list from the drawn rows: an exercise with no measurable result counts in neither', () => {
  const tally = (i: number, reps: number) => ({ exerciseId: String(i), name: `Exercise ${i}`, style: 'weight' as const, perSide: false, best: reps ? { weightKg: 50, reps } : null, heaviestKg: reps ? 50 : null, bestReps: reps, bestSeconds: 0, meters: 0 });
  // 10 with a result and 2 without: the summary counts 10, the full list stores 12.
  const all = Array.from({ length: 12 }, (_, i) => ({ now: tally(i, i === 1 || i === 3 ? 0 : 8), before: null }));
  const summary = { hasPrevious: false, metric: 'load' as const, current: 4000, previous: null, up: 0, same: 0, total: 10 };
  const label = (stored: number) => {
    const rows = shareSummaryView(summary, all.slice(0, stored), { weight: 'kg', distance: 'km' }).rows.length;
    return seeAllExercises(rows, listWasCut(rows, summary));
  };
  expect(label(12)).toBe('See all 10 exercises');
  // 10 stored of 12 is as many as the summary counts, but only 8 of them have a row.
  expect(label(10)).toBe('See exercises');
});

describe('roomCurve', () => {
  it('gives the shadow its room on a page at rest and only the gap while swiping', () => {
    const c = roomCurve(3, 100);
    const at = (x: number) => c.outputRange[c.inputRange.indexOf(x)];
    for (const x of [0, 100, 200]) expect(at(x)).toBe(SHADOW_ROOM);
    expect(c.inputRange).toEqual([0, 6, 94, 100, 106, 194, 200]);
    for (const x of [6, 94, 106, 194]) expect(at(x)).toBe(GALLERY_GAP);
  });

  it('is steady for a single page', () => {
    expect(roomCurve(1, 100)).toEqual({ inputRange: [0, 100], outputRange: [SHADOW_ROOM, SHADOW_ROOM] });
  });
});

describe('which pages a shared workout has', () => {
  type Card = Extract<CommunityCard, { kind: 'workout' }>;
  const tally = (i: number) => ({ exerciseId: String(i), name: `Exercise ${i}`, style: 'weight' as const, perSide: false, best: { weightKg: 50, reps: 8 }, heaviestKg: 50, bestReps: 8, bestSeconds: 0, meters: 0 });
  const summary = { hasPrevious: true, metric: 'load' as const, current: 1500, previous: 1400, up: 1, same: 1, total: 2 };
  const exercises = [1, 2].map((i) => ({ now: tally(i), before: tally(i) }));
  const plan = (card: object, photos: number, inFeed: boolean) => {
    const c = { kind: 'workout', logId: 'x', workoutName: 'Push day', finishedAt: '2026-12-24T08:00:00Z', stickerKey: null, multiple: null, shiny: false, ...card } as unknown as Card;
    const view = c.summary ? shareSummaryView(c.summary, c.summaryExercises ?? null, { weight: 'kg', distance: 'km' }) : null;
    const p = galleryPlan(c, view, photos, inFeed);
    return { pages: p.pages.map((x) => (x.kind === 'photo' ? `photo ${x.photo}` : x.kind)), seeAll: p.seeAll, list: p.list };
  };
  const full = { stickerKey: 'yeti', summary, summaryExercises: exercises };

  it('sticker, summary, then the photos in order', () => {
    expect(plan(full, 2, true)).toEqual({ pages: ['card', 'summary', 'photo 0', 'photo 1'], seeAll: true, list: false });
  });
  it('sticker only', () => {
    expect(plan({ stickerKey: 'yeti' }, 0, true)).toEqual({ pages: ['card'], seeAll: false, list: false });
    expect(plan({ stickerKey: 'yeti' }, 1, true).pages).toEqual(['card', 'photo 0']);
  });
  it('summary only (shared without the sticker): no card page', () => {
    expect(plan({ ...full, stickerKey: null }, 0, true)).toEqual({ pages: ['summary'], seeAll: true, list: false });
    expect(plan({ ...full, stickerKey: null }, 1, true).pages).toEqual(['summary', 'photo 0']);
  });
  it('an old card without a summary, with or without a sticker', () => {
    expect(plan({}, 0, true)).toEqual({ pages: ['card'], seeAll: false, list: false });
    expect(plan({}, 2, false)).toEqual({ pages: ['card', 'photo 0', 'photo 1'], seeAll: false, list: false });
  });
  it('no exercise list on the card: no row in the feed and no list on the post page', () => {
    const card = { stickerKey: 'yeti', summary };
    expect(plan(card, 0, true)).toEqual({ pages: ['card', 'summary'], seeAll: false, list: false });
    expect(plan(card, 0, false)).toEqual({ pages: ['card', 'summary'], seeAll: false, list: false });
    expect(plan({ ...card, summaryExercises: [] }, 0, true).seeAll).toBe(false);
  });
  it('on the post page the list replaces the row', () => {
    expect(plan(full, 1, false)).toEqual({ pages: ['card', 'summary', 'photo 0'], seeAll: false, list: true });
  });
});

describe('opensInCard', () => {
  it('keeps the white card on the page of a shared workout only', () => {
    expect(opensInCard({ card: { kind: 'workout' } as Extract<CommunityCard, { kind: 'workout' }> })).toBe(true);
    expect(opensInCard({ card: { kind: 'sticker', stickerKey: 'fox', shiny: false, count: 1 } })).toBe(false);
    expect(opensInCard({ card: null })).toBe(false);
  });
});
