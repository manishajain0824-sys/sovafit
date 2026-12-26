import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { strengthExerciseRows, type StrengthPoint } from '@caltracker/shared';
import { StrengthSection } from './strength-section';

const pt = (date: string, weightKg: number): StrengthPoint => ({ date, e1rmKg: weightKg, bestSet: { weightKg, reps: 8 }, heaviestSet: { weightKg, reps: 8 } });

describe('StrengthSection', () => {
  it('reads each row as its heaviest weight, and an assisted exercise as its least help', () => {
    const rows = strengthExerciseRows(
      [
        { exerciseId: 'sq', name: 'Barbell Squat', points: [pt('2026-11-01', 60), pt('2026-11-08', 70), pt('2026-11-15', 65)] },
        { exerciseId: 'ap', name: 'Assisted Pull-Up', points: [pt('2026-11-01', 25), pt('2026-11-08', 15), pt('2026-11-15', 20)] },
      ],
      'kg',
      '2026-11-19',
    );
    const html = renderToStaticMarkup(<StrengthSection clientId="c1" rows={rows} />);
    expect(html).toContain('Barbell Squat: heaviest 70 kg,');
    expect(html).toContain('Assisted Pull-Up: least help 15 kg assist,');
  });
});
