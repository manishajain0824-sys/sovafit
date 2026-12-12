import { describe, expect, it } from 'vitest';
import { epochDay, extraPhotoIndex, hashId, PHOTO_TARGET, photoFrame, WORKOUT_PHOTOS, workoutPhoto, workoutPhotoIndex } from './workout-photos';

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A run of days from 4 Dec 2026 long enough to cover every place in the 6-day cycle twice. */
const DAYS = Array.from({ length: 12 }, (_, i) => addDays('2026-12-04', i));

describe('workout photos', () => {
  it('has the six photos', () => {
    expect(WORKOUT_PHOTOS).toHaveLength(6);
    expect(new Set(WORKOUT_PHOTOS.map((p) => p.source)).size).toBe(6);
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
    // 20 791 mod 6 = 1: the cycle's second day starts on photo index 2.
    expect(workoutPhotoIndex('w1', '2026-12-04')).toBe(2);
    expect(workoutPhoto('w1', '2026-12-04')).toBe(WORKOUT_PHOTOS[workoutPhotoIndex('w1', '2026-12-04')]);
  });

  it('never repeats on neighbouring days, and uses all six over six days', () => {
    const run = DAYS.map((d, i) => workoutPhotoIndex(`w${i}`, d));
    for (let i = 1; i < run.length; i++) expect(run[i]).not.toBe(run[i - 1]);
    for (let i = 0; i + 6 <= run.length; i++) expect(new Set(run.slice(i, i + 6)).size).toBe(6);
  });

  it("keeps a day's first two workouts off the photos of the day before and after", () => {
    for (let i = 1; i + 1 < DAYS.length; i++) {
      const day = ['b', 'a'];
      const mine = day.map((id) => workoutPhotoIndex(id, DAYS[i], day));
      expect(new Set(mine).size).toBe(2);
      // Neighbouring days with two workouts each: four different photos (no swapping the same pair).
      const prev = ['p', 'q'].map((id) => workoutPhotoIndex(id, DAYS[i - 1], ['p', 'q']));
      const next = ['n', 'o'].map((id) => workoutPhotoIndex(id, DAYS[i + 1], ['n', 'o']));
      expect(new Set([...prev, ...mine]).size).toBe(4);
      expect(new Set([...mine, ...next]).size).toBe(4);
    }
  });

  it('gives each workout on a day its own photo', () => {
    const day = ['b', 'a', 'c'];
    expect(new Set(day.map((id) => workoutPhotoIndex(id, '2026-12-04', day))).size).toBe(3);
  });

  it("doesn't depend on the order a screen lists the day in", () => {
    expect(workoutPhotoIndex('a', '2026-12-04', ['a', 'b'])).toBe(workoutPhotoIndex('a', '2026-12-04', ['b', 'a']));
    expect(workoutPhotoIndex('b', '2026-12-04', ['a', 'b'])).toBe(workoutPhotoIndex('b', '2026-12-04', ['b', 'a', 'b']));
  });

  it("carries a day's rotation on to its extra workouts", () => {
    for (let i = 1; i < DAYS.length; i++) {
      const a = [workoutPhotoIndex('p1', DAYS[i - 1]), extraPhotoIndex('x1', DAYS[i - 1], ['p1'])];
      const b = [workoutPhotoIndex('p2', DAYS[i]), extraPhotoIndex('x2', DAYS[i], ['p2'])];
      expect(new Set([...a, ...b]).size).toBe(4);
      expect(a[1]).toBe((a[0] + 1) % 6);
    }
    // Two extras on a day: each its own, after the planned ones; order-independent.
    const a = extraPhotoIndex('xa', '2026-12-04', ['p'], ['xb', 'xa']);
    const b = extraPhotoIndex('xb', '2026-12-04', ['p'], ['xa', 'xb']);
    expect(new Set([workoutPhotoIndex('p', '2026-12-04'), a, b]).size).toBe(3);
    // No day: the id's hash.
    expect(extraPhotoIndex('x', null, [])).toBe(hashId('x') % 6);
  });

  it('works before 1970 (no negative index)', () => {
    for (const d of ['1969-12-31', '1969-12-27', '1900-01-01']) {
      const i = workoutPhotoIndex('w', d);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(6);
    }
  });

  it('hashes the id of a workout with no day (an extra one), stably', () => {
    expect(hashId('abc')).toBe(hashId('abc'));
    expect(hashId('')).toBe(0x811c9dc5);
    const id = '0f6c1c3e-2b1a-4c7e-9d55-7a3b2c1d0e9f';
    expect(workoutPhotoIndex(id, null)).toBe(hashId(id) % 6);
    expect(workoutPhotoIndex(id, '')).toBe(hashId(id) % 6);
    const seen = new Set(Array.from({ length: 200 }, (_, i) => workoutPhotoIndex(`log-${i}`, null)));
    expect(seen.size).toBe(6);
  });

  it('covers the whole card with each photo, its subject as near the target as the edges allow', () => {
    for (const p of WORKOUT_PHOTOS) {
      for (const [w, h] of [
        [363, 110],
        [363, 296],
        [363, 420],
      ]) {
        const f = photoFrame(p, w, h);
        expect(f.width / f.height).toBeCloseTo(p.width / p.height, 5);
        expect(f.left).toBeLessThanOrEqual(0);
        expect(f.top).toBeLessThanOrEqual(0);
        expect(f.left + f.width).toBeGreaterThanOrEqual(w - 1e-6);
        expect(f.top + f.height).toBeGreaterThanOrEqual(h - 1e-6);
      }
    }
    // A wide photo on a tall card has room to move sideways: its subject lands on the target.
    const p = WORKOUT_PHOTOS[0];
    const f = photoFrame(p, 363, 296);
    expect(f.left + p.focus.x * f.width).toBeCloseTo(PHOTO_TARGET.x * 363, 5);
  });
});
