import type { IsoDate } from '@caltracker/shared';
import type { EnergyData } from './energy';

// Shared by the energy tests: Thursday 17 Dec 2026, a linear plan, an InBody scan on 1 Dec, 80 kg.
export const d = (s: string): IsoDate => s;
// Thursday 17 Dec 2026; this week is Mon 14 to Sun 20 Dec.
export const WEEKS = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'].map(d);

export const log = (id: string, finishedOn: string, extra: Partial<EnergyData['logs'][number]['log']> = {}) => ({
  id,
  name: `Workout ${id}`,
  finishedOn: d(finishedOn),
  // 60 minutes, effort Good (3): (5.0 - 1) x 80 kg x 1 h = 320 kcal
  log: { startedAt: `${finishedOn}T09:00:00Z`, finishedAt: `${finishedOn}T10:00:00Z`, autoFinished: false, feel: 3, sets: [], ...extra },
});

export function fixture(over: Partial<EnergyData> = {}): EnergyData {
  return {
    timeZone: 'UTC',
    units: 'kg',
    today: d('2026-12-17'),
    weekStarts: WEEKS,
    baseFactor: 1.2,
    factorIsDefault: true,
    base: { calories: 2400, protein: 150, carbs: 250, fat: 70 },
    plans: [],
    temps: [],
    scheduled: [
      { date: d('2026-12-14'), name: 'Lower body' },
      { date: d('2026-12-16'), name: 'Upper body' },
      { date: d('2026-12-19'), name: 'Full body' },
    ],
    logs: [log('a', '2026-12-14'), log('b', '2026-12-16')],
    scans: [{ date: d('2026-12-01'), bmrKcal: 1800, weightKg: 80 }],
    weighIns: [{ date: d('2026-12-10'), weightKg: 80 }],
    profile: { heightCm: 180, age: 30, sex: 'male', bodyFatPct: null, leanMassKg: null },
    ...over,
  };
}

