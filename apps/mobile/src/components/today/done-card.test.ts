import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { space } from '@caltracker/design-tokens';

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
  it('keeps the approved spacing: 18 sides, 18 top, 16 bottom; Up next 14 top, 16 bottom; gaps 10, 8 and 12', () => {
    expect(space).toMatchObject({ 2: 8, 2.5: 10, 3: 12, 3.5: 14, 4: 16, 4.5: 18 });
    expect(done).toContain('{ paddingHorizontal: space[4.5], paddingTop: space[4.5], paddingBottom: space[4], gap: space[2], minHeight: 64 }');
    expect(done).toContain('style={[styles.row, styles.top, { gap: space[2.5] }]}');
    expect(upNext).toContain('{ paddingHorizontal: space[4.5], paddingTop: space[3.5], paddingBottom: space[4], gap: stacked ? space[1] : space[3], minHeight: tapTarget.min }');
  });
  it('with Up next the card adds no padding or gap of its own: the two rows carry the 18 (seen in the simulator: 34 at the sides)', () => {
    expect(done).toContain('<View style={[l1Card(scheme), styles.doneShell, styles.clip, photo && [styles.photoShade, styles.photoEdge]]}>');
    expect(cards).toContain('doneShell: { padding: 0, gap: 0 },');
  });
  it('lets a long title wrap to three lines over a photo, two on the plain card', () => {
    expect(done.match(/numberOfLines=\{[^}]*\}/g)).toEqual(['numberOfLines={photo ? 3 : 2}']);
  });
  it('is still one button with the same label, and the divider stops short at both ends', () => {
    expect(done).toContain('accessibilityLabel={`${workout.name} done. ${line}`}');
    expect(upNext).toContain('insetEnd={space[4.5]}');
    expect(upNext).toContain('{ left: space[4.5], right: space[4.5] }');
  });
  it('look fixes after the first phone pictures (24 Dec): a drawn tick, the photo never past its shade, title 22 on 28', () => {
    // The text tick had about 30% less ink than drawn (stroke 1.7 to 2.0; drawn about 2.6): 14 pt icon, stroke 4.2 of 24 = 2.45 pt.
    expect(done).not.toContain('\u2713');
    expect(done).toContain('<TickIcon size={14} strokeWidth={4.2} color={palette.onSuccess} />');
    expect(read('../ui/icons.tsx')).toContain('strokeWidth={strokeWidth}');
    // The photo is taller than the card and used to show, unshaded, in the card's 1 pt border rows (top and bottom).
    const photo = read('../ui/card-photo.tsx');
    expect(photo).toContain('style={[StyleSheet.absoluteFill, styles.clip]}');
    expect(photo).toContain("clip: { overflow: 'hidden' },");
    expect(cards).toContain("doneTitleRefresh: { fontFamily: fontFamilyFor('serif', 700), fontSize: 22, lineHeight: 28 },");
  });
  it('has its own shade, stronger at the right; the other photo cards keep theirs', () => {
    expect(done.match(/<CardPhoto wide /g)).toHaveLength(2);
    expect(cards.match(/<CardPhoto wide /g)).toHaveLength(2);
    expect(read('../../app/(app)/(tabs)/workouts.tsx')).not.toContain('<CardPhoto wide');
    expect(PHOTO_SHADE_WIDE).toEqual({
      dark: [[0, 0.8], [50, 0.72], [80, 0.65], [100, 0.63]],
      light: [[0, 0.86], [50, 0.8], [80, 0.75], [100, 0.74]],
    });
    for (const [wide, shared] of [[PHOTO_SHADE_WIDE.dark, PHOTO_SHADE], [PHOTO_SHADE_WIDE.light, PHOTO_SHADE_LIGHT]] as const) {
      expect(wide[0]).toEqual(shared[0]);
      for (const i of [1, 2, 3]) expect(wide[i][1]).toBeGreaterThan(shared[i][1]);
    }
    expect(photoShade('light', true)).toContain(`${PHOTO_SHADE_WIDE.light[3][1]}) 100%`);
    expect(photoShade('dark')).toContain(`${PHOTO_SHADE[3][1]}) 100%`);
  });
  // Offline finish, app opened again (27 Dec 2026): the card counted from the server's older copy ("0 of 3 sets").
  it("counts sets from the phone's own copy of the workout first, the stored one included", () => {
    expect(done).toContain('const { log: stored, finishedLog, pending } = useActiveLog();');
    expect(done).toContain('const local = phoneCopy(logId, stored, finishedLog, pending);');
    expect(done).toContain('const log = doneCardLog(logId, local, remote, kept);');
    // The order itself (drop the server's copy, read again once the phone has none) is run in active-log.test.ts.
    expect(done).toMatch(/useEffect\(\(\) => \{\s*if \(local\) setKept\(local\);\s*return watchServerCopy\(logId, local, fetchLog, setRemote\);\s*\}, \[logId, local\]\);/);
    expect(done).not.toContain('local ?? remote');
  });
});
