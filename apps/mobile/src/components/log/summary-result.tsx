import type { SummaryView } from '@caltracker/shared';
import { AmrapSummaryView, type useAmrapSummary } from './amrap-summary-cards';
import { BigTotalCard, CompareCard, ExerciseList, StatsStrip, SummaryHeroCard } from './summary-cards';

/**
 * The workout summary's result cards, the same on the screen and in the saved picture (`still`). A first time has nothing
 * to compare, so the total weight lifted stands in for the comparison cards. AMRAPs have their own cards after the
 * exercise rows; a workout where only AMRAPs counted has no weight cards, and its first score is the hero.
 */
export type SummaryAmrap = ReturnType<typeof useAmrapSummary> & { only: boolean };

export function SummaryResult({ view, amrap, still }: { view: SummaryView; amrap?: SummaryAmrap; still?: boolean }) {
  const { hero, stats, compare, rows, firstTotal } = view;
  return (
    <>
      {amrap?.only ? null : (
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
        </>
      )}
      {rows.length > 0 ? <ExerciseList rows={rows} still={still} /> : null}
      {amrap ? <AmrapSummaryView cards={amrap.cards} details={amrap.details} hero={amrap.only} still={still} /> : null}
    </>
  );
}
