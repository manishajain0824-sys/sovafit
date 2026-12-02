'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildExerciseIndex, searchExercises, type ExerciseIndexRow, type ExercisePick, type SearchFilters } from '@caltracker/shared';
import { exerciseImageUrl, loadExerciseIndex, rowImageSrc, type LoadedExerciseIndex } from '@/lib/exercise-index';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { Chip, ErrorText, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { Photo } from './photo';
import { Highlighted } from './result-list';
import styles from './exercise-search.module.css';

const PAGE_SIZE = 50;
const NO_FILTERS: SearchFilters = { muscles: [], equipment: [], customOnly: false };

const toPick = (r: ExerciseIndexRow): ExercisePick => ({
  id: r.id,
  name: r.name,
  trackingType: r.trackingType,
  equipment: r.equipment,
  ...(r.defaultRows !== undefined ? { defaultRows: r.defaultRows } : {}),
  ...(r.perSide !== undefined ? { perSide: r.perSide } : {}),
});

/** An extra row above the library results (the coach's substitutes in the logger's Swap). */
export type QuickPickExtra = { key: string; exerciseId: string; name: string; line: string | null; onPick: () => void };

/**
 * A quick exercise picker: the shared exercise search (the same typo-tolerant `searchExercises`, rows with photo,
 * muscles and equipment) without filter chips, favourite stars or the preview pane. A tap on a row picks it at once.
 * Used where one quick pick is all that's needed (Swap in the coach's session logger).
 */
/** Shared so a caller without extras doesn't rebuild the search on every render. */
const NO_EXTRAS: readonly never[] = [];

export function ExerciseQuickPick({
  workspaceId,
  excludeId,
  extraTitle,
  extras = NO_EXTRAS,
  allTitle = 'All exercises',
  onPick,
}: {
  workspaceId: string;
  /** Not listed (the exercise being swapped). */
  excludeId?: string;
  /** The heading over `extras` ("Coach's substitutes"). */
  extraTitle?: string;
  extras?: readonly QuickPickExtra[];
  /** The heading over the library results, shown only when there are extras. */
  allTitle?: string;
  onPick: (pick: ExercisePick) => void;
}) {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [data, setData] = useState<LoadedExerciseIndex | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);
  const { query, setQuery, debounced } = useSearchQuery({ initial: '', delay: 0 });

  useEffect(() => {
    let stale = false;
    loadExerciseIndex(supabase, workspaceId)
      .then((d) => {
        if (!stale) setData(d);
      })
      .catch(() => {
        if (!stale) setError(true);
      });
    return () => {
      stale = true;
    };
  }, [supabase, workspaceId]);

  const index = useMemo(() => (data ? buildExerciseIndex(data.index) : null), [data]);
  const boosts = useMemo(() => ({ favourites: new Set(data?.favourites ?? []), recent: data?.recent ?? [] }), [data]);
  // An exercise listed as an extra (a coach's substitute) is only there, so it is always picked the extra's way.
  const extraIds = useMemo(() => new Set(extras.map((e) => e.exerciseId)), [extras]);
  const hits = useMemo(
    () => (index ? searchExercises(index, debounced, NO_FILTERS, boosts).filter((h) => h.row.id !== excludeId && !extraIds.has(h.row.id)) : []),
    [index, debounced, boosts, excludeId, extraIds],
  );
  const rowsById = useMemo(() => new Map((data?.index ?? []).map((r) => [r.id, r])), [data]);
  // The extras answer the same search (smart, by name); with nothing typed they all show.
  const extraHits = useMemo(() => {
    if (!debounced.trim()) return extras.map((e) => ({ extra: e, ranges: [] as Array<[number, number]> }));
    const own = buildExerciseIndex(
      extras.map((e) => ({ ...(rowsById.get(e.exerciseId) ?? emptyRow(e.exerciseId)), id: e.key, name: e.name })),
    );
    return searchExercises(own, debounced, NO_FILTERS, { favourites: new Set(), recent: [] }).flatMap((h) => {
      const extra = extras.find((e) => e.key === h.row.id);
      return extra ? [{ extra, ranges: h.highlight }] : [];
    });
  }, [extras, debounced, rowsById]);
  const imageUrl = (path: string) => exerciseImageUrl(supabase, path);

  // The button's name is everything it shows (name, note, muscles, equipment), so what is read matches what is seen.
  const row = (key: string, name: ReactNode, r: ExerciseIndexRow | undefined, line: string | null, pick: () => void): ReactNode => (
    <li key={key} className={styles.rowWrap}>
      <button type="button" className={styles.quickRow} onClick={pick}>
        <Photo src={r ? rowImageSrc(r, imageUrl) : null} alt="" width={48} height={48} className={styles.thumb ?? ''} />
        <span className={styles.rowText}>
          <span className={styles.rowName}>{name}</span>
          {line ? <span className={styles.caption}>{line}</span> : null}
          {r ? (
            <span className={styles.tags}>
              {r.primaryMuscles.slice(0, 2).map((m) => (
                <Chip key={m} tone="neutral">
                  {m}
                </Chip>
              ))}
              {r.equipment ? <Chip tone="neutral">{r.equipment}</Chip> : null}
              {r.source === 'custom' ? <Chip tone="info">Custom</Chip> : null}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );

  return (
    <div className={styles.quick}>
      <SearchBox
        label="Search exercises"
        value={query}
        onChange={(v) => {
          setQuery(v);
          setShown(PAGE_SIZE);
        }}
        onEnter={() => {
          const first = hits[0]?.row;
          if (extraHits.length === 0 && first) onPick(toPick(first));
        }}
      />
      {error ? <ErrorText code="exercises_load_failed" /> : null}
      {extraHits.length > 0 ? (
        <section className={styles.quickSection} aria-label={extraTitle}>
          {extraTitle ? <h3 className={styles.quickHeading}>{extraTitle}</h3> : null}
          <ul className={styles.list}>
            {extraHits.map(({ extra, ranges }) =>
              row(extra.key, <Highlighted name={extra.name} ranges={ranges} />, rowsById.get(extra.exerciseId), extra.line, extra.onPick),
            )}
          </ul>
        </section>
      ) : null}
      <section className={styles.quickSection} aria-label={extraHits.length > 0 ? allTitle : 'Exercises'} aria-busy={!data && !error}>
        {extraHits.length > 0 ? <h3 className={styles.quickHeading}>{allTitle}</h3> : null}
        {data && hits.length === 0 ? (
          <div className={styles.empty}>
            <SearchEmpty things="exercises" query={debounced} onClear={() => setQuery('')} />
          </div>
        ) : (
          <ul className={styles.list}>
            {hits.slice(0, shown).map((h) =>
              row(h.row.id, <Highlighted name={h.row.name} ranges={h.highlight} />, h.row, null, () => onPick(toPick(h.row))),
            )}
          </ul>
        )}
        {hits.length > shown ? (
          <button type="button" className={styles.showMore} onClick={() => setShown((n) => n + PAGE_SIZE)}>
            Show more ({hits.length - shown} left)
          </button>
        ) : null}
      </section>
    </div>
  );
}

const emptyRow = (id: string): ExerciseIndexRow => ({
  id,
  name: '',
  primaryMuscles: [],
  secondaryMuscles: [],
  equipment: null,
  category: null,
  trackingType: 'weight_reps',
  source: 'builtin',
  imagePath: null,
});
