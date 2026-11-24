'use client';

import { useState } from 'react';
import type { ExerciseIndexRow } from '@caltracker/shared';
import { Button, ButtonLink, Chip } from '@/components/ui';
import type { ExerciseDetail } from '@/lib/exercise-index';
import { Photo } from './photo';
import styles from './exercise-search.module.css';

type Props = {
  row: ExerciseIndexRow;
  /** Null until the photos and instructions load. */
  detail: ExerciseDetail | null;
  imageUrl: (path: string) => string;
  /** The primary button. Omitted when the mode has none for this row. */
  action: { label: string; onClick: () => void } | { label: string; href: string } | null;
  /** True when loading the photos and instructions failed. */
  detailFailed: boolean;
  onBack: () => void;
};

/** The right-hand pane: two photos, every muscle, equipment and the instructions collapsed after 2 lines. */
export function Preview({ row, detail, imageUrl, action, detailFailed, onBack }: Props) {
  const [expanded, setExpanded] = useState(false);
  // The coach's own pictures (signed links) win over our illustrations, in the list thumbnail too while loading.
  const first = row.thumbUrl ?? (row.imagePath ? imageUrl(row.imagePath) : null);
  const urls = detail ? (detail.pictureUrls.length > 0 ? detail.pictureUrls : detail.imagePaths.map(imageUrl)) : first ? [first] : [];
  const muscles = [...row.primaryMuscles, ...row.secondaryMuscles];
  const steps = detail?.instructions ?? [];

  return (
    <div className={styles.previewBody}>
      <button type="button" className={styles.back} onClick={onBack}>
        ← Back to list
      </button>
      <h3 className={styles.previewName}>{row.name}</h3>
      <div className={styles.photos}>
        {urls.length > 0 ? (
          urls.slice(0, 2).map((u, i) => (
            <Photo key={u} src={u} alt={`${row.name}, ${i === 0 ? 'start' : 'end'} position`} width={240} height={160} className={styles.photo ?? ''} />
          ))
        ) : (
          <Photo src={null} alt={`${row.name}`} width={240} height={160} className={styles.photo ?? ''} />
        )}
      </div>
      <div className={styles.tags} aria-label="Muscles and equipment">
        {muscles.map((m, i) => <Chip key={m} tone="neutral">{i < row.primaryMuscles.length ? m : `${m} (secondary)`}</Chip>)}
        {row.equipment ? <Chip tone="neutral">{row.equipment}</Chip> : null}
      </div>
      {detailFailed ? <p className={styles.detailError}>Couldn&apos;t load details</p> : null}
      {steps.length > 0 ? (
        <div>
          <p className={expanded ? styles.stepsOpen : styles.steps}>{steps.join(' ')}</p>
          <button type="button" className={styles.more} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'less' : 'more'}
          </button>
        </div>
      ) : null}
      {action ? (
        'href' in action ? (
          // Opening a page (Details, Edit) is not the view's main action: the page's "+ New exercise" is (UI rules §2.1).
          <ButtonLink href={action.href} variant="secondary" className={styles.addButton}>{action.label}</ButtonLink>
        ) : (
          <Button className={styles.addButton} onClick={action.onClick}>{action.label}</Button>
        )
      ) : null}
    </div>
  );
}
