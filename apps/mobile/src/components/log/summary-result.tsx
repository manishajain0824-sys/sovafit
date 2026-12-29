import type { SummaryView } from '@caltracker/shared';
import { BigTotalCard, CompareCard, ExerciseList, StatsStrip, SummaryHeroCard } from './summary-cards';

/**
 * The workout summary's result cards, the same on the screen and in the saved picture (`still`). A first time has nothing
 * to compare, so the total weight lifted stands in for the comparison cards.
 */
export function SummaryResult({ view, still }: { view: SummaryView; still?: boolean }) {
  const { hero, stats, compare, rows, firstTotal } = view;
  return (
    <>
      {hero ? <SummaryHeroCard hero={hero} ring={hero.ringText !== '—'} still={still} /> : null}
      {firstTotal ? (
        <BigTotalCard total={firstTotal} still={still} />
      ) : (
        <>
          {stats ? <StatsStrip stats={stats} still={still} /> : null}
          {compare ? <CompareCard card={compare} still={still} /> : null}
        </>
      )}
      {rows.length > 0 ? <ExerciseList rows={rows} still={still} /> : null}
    </>
  );
}
