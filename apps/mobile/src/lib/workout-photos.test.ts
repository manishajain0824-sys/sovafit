import { describe, expect, it } from 'vitest';
import { darkTone, epochDay, extraPhotoIndex, hashId, WORKOUT_PHOTOS, workoutPhoto, workoutPhotoIndex } from './workout-photos';

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe('workout photos', () => {
  it('has the eight photos', () => {
    expect(WORKOUT_PHOTOS).toHaveLength(8);
    expect(new Set(WORKOUT_PHOTOS.map((p) => p.source)).size).toBe(8);
  });

  it('tones down only the pale photos on dark cards', () => {
    expect(WORKOUT_PHOTOS.map((p) => p.darkOpacity)).toEqual([0.6, 0.55, 1, 0.65, 1, 1, 0.75, 1]);
  });

  it('counts calendar days', () => {
    expect(epochDay('1970-01-01')).toBe(0);
    expect(epochDay('1970-01-02')).toBe(1);
    expect(epochDay('2026-12-04')).toBe(20_791);
    expect(epochDay('1969-12-31')).toBe(-1);
    expect(epochDay('')).toBeNull();
    expect(epochDay(null)).toBeNull();
    expect(epochDay('4 Dec')).toBeNull();
  });

  it('gives the same workout the same photo every time', () => {
    expect(workoutPhotoIndex('w1', '2026-12-04')).toBe(workoutPhotoIndex('w1', '2026-12-04'));
    expect(workoutPhotoIndex('w1', '2026-12-04')).toBe((3 * 20_791) % 8);
    expect(workoutPhoto('w1', '2026-12-04')).toBe(WORKOUT_PHOTOS[workoutPhotoIndex('w1', '2026-12-04')]);
  });

  it('never repeats on neighbouring days, and uses all eight over eight days', () => {
    const start = '2026-11-30';
    const week = Array.from({ length: 8 }, (_, i) => workoutPhotoIndex(`w${i}`, addDays(start, i)));
    for (let i = 1; i < week.length; i++) expect(week[i]).not.toBe(week[i - 1]);
    expect(new Set(week).size).toBe(8);
  });

  it('gives each workout on a day its own photo, and none matches the next or previous day', () => {
    const day = ['b', 'a', 'c'];
    const same = day.map((id) => workoutPhotoIndex(id, '2026-12-04', day));
    expect(new Set(same).size).toBe(3);
    for (const id of day) {
      const mine = workoutPhotoIndex(id, '2026-12-04', day);
      expect(mine).not.toBe(workoutPhotoIndex('x', '2026-12-03'));
      expect(mine).not.toBe(workoutPhotoIndex('y', '2026-12-05'));
    }
  });

  it("doesn't depend on the order a screen lists the day in", () => {
    expect(workoutPhotoIndex('a', '2026-12-04', ['a', 'b'])).toBe(workoutPhotoIndex('a', '2026-12-04', ['b', 'a']));
    expect(workoutPhotoIndex('b', '2026-12-04', ['a', 'b'])).toBe(workoutPhotoIndex('b', '2026-12-04', ['b', 'a', 'b']));
  });

  it("carries a day's rotation on to its extra workouts, so neighbouring days never swap the same photos", () => {
    // Tue: one planned + one extra; Wed: the same (the review saw 5, 8 then 8, 5 with hashed extras).
    const tue = [workoutPhotoIndex('p1', '2026-12-01'), extraPhotoIndex('x1', '2026-12-01', ['p1'])];
    const wed = [workoutPhotoIndex('p2', '2026-12-02'), extraPhotoIndex('x2', '2026-12-02', ['p2'])];
    expect(new Set([...tue, ...wed]).size).toBe(4);
    expect(tue[1]).toBe((tue[0] + 1) % 8);
    // Two extras on a day: each its own, after the planned ones; order-independent.
    const a = extraPhotoIndex('xa', '2026-12-04', ['p'], ['xb', 'xa']);
    const b = extraPhotoIndex('xb', '2026-12-04', ['p'], ['xa', 'xb']);
    expect(new Set([workoutPhotoIndex('p', '2026-12-04'), a, b]).size).toBe(3);
    // No day: the id's hash.
    expect(extraPhotoIndex('x', null, [])).toBe(hashId('x') % 8);
  });

  it('works before 1970 (no negative index)', () => {
    const i = workoutPhotoIndex('w', '1969-12-31');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(8);
  });

  it('hashes the id of a workout with no day (an extra one), stably', () => {
    expect(hashId('abc')).toBe(hashId('abc'));
    expect(hashId('')).toBe(0x811c9dc5);
    const id = '0f6c1c3e-2b1a-4c7e-9d55-7a3b2c1d0e9f';
    expect(workoutPhotoIndex(id, null)).toBe(hashId(id) % 8);
    expect(workoutPhotoIndex(id, '')).toBe(hashId(id) % 8);
    // Spread: 200 ids land on every photo.
    const seen = new Set(Array.from({ length: 200 }, (_, i) => workoutPhotoIndex(`log-${i}`, null)));
    expect(seen.size).toBe(8);
  });

  it('tones photo-8 down a little more on a small card in Dark, and only there', () => {
    const p8 = WORKOUT_PHOTOS[7];
    expect(darkTone(p8)).toBe(1);
    expect(darkTone(p8, true)).toBe(0.8);
    // The others keep their tone on every card.
    for (const p of WORKOUT_PHOTOS.slice(0, 7)) expect(darkTone(p, true)).toBe(p.darkOpacity);
  });
});
