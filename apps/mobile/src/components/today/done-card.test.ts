import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Today's done card, version B (MJ, 24 Dec 2026). The card renders natively, so its layout is pinned in the source; the
// simulator pictures show it.
vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));
const { PHOTO_SHADE, PHOTO_SHADE_LIGHT, PHOTO_SHADE_WIDE, photoShade } = await import('../../theme/theme');
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cards = read('./today-cards.tsx');
const done = cards.slice(cards.indexOf('function DoneRow('), cards.indexOf('function UpNextRow('));
const upNext = cards.slice(cards.indexOf('function UpNextRow('), cards.indexOf('// ---- Rest day'));

describe("Today's done card", () => {
  it('puts the tick beside the title, then the sets line and View log on one line from the card edge', () => {
    const [tick, title, sets, link] = ['styles.doneTick}', 'testID={`done-${workout.id}`}', '{line}</Text>', 'testID={`view-log-${workout.id}`}'].map((x) => done.indexOf(x));
    expect(tick).toBeGreaterThan(-1);
    expect(title).toBeGreaterThan(tick);
    expect(sets).toBeGreaterThan(title);
    expect(link).toBeGreaterThan(sets);
    expect(cards).toContain('const DONE_TICK = 28;');
    expect(done).toContain('stacked ? [styles.upNextStacked'); // large text: the link under the words
    expect(done).not.toContain('maxWidth');
  });
  it('is still one button with the same label, and the divider stops short at both ends', () => {
    expect(done).toContain('accessibilityLabel={`${workout.name} done. ${line}`}');
    expect(upNext).toContain('insetEnd={space[4.5]}');
    expect(upNext).toContain('{ left: space[4.5], right: space[4.5] }');
  });
  it('has its own shade, stronger at the right; the other photo cards keep theirs', () => {
    expect(done.match(/<CardPhoto wide /g)).toHaveLength(2);
    expect(cards.match(/<CardPhoto wide /g)).toHaveLength(2);
    expect(read('../../app/(app)/(tabs)/workouts.tsx')).not.toContain('<CardPhoto wide');
    for (const [wide, shared] of [[PHOTO_SHADE_WIDE.dark, PHOTO_SHADE], [PHOTO_SHADE_WIDE.light, PHOTO_SHADE_LIGHT]] as const) {
      expect(wide[0]).toEqual(shared[0]);
      for (const i of [1, 2, 3]) expect(wide[i][1]).toBeGreaterThan(shared[i][1]);
    }
    expect(photoShade('light', true)).toContain(`${PHOTO_SHADE_WIDE.light[3][1]}) 100%`);
    expect(photoShade('dark')).toContain(`${PHOTO_SHADE[3][1]}) 100%`);
  });
});
