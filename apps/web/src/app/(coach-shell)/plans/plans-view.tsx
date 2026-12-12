'use client';

import { useState } from 'react';
import { formatPlanMoney, priceColumns, sampleCoachingPlan, type SavedPlan } from '@caltracker/shared';
import { Button, ButtonLink, ErrorText, PageHeader } from '@/components/ui';
import { saveNewPlan } from '@/lib/coaching-plans/data';
import { ListSkeleton } from '../shell-skeleton';
import { useSavedPlan } from './use-saved-plan';
import styles from './plans.module.css';

/** Coaching Plans: what is saved (a short preview and Present), or an empty state with "Start from sample". */
export function PlansView() {
  const { state, reload, supabase, coach } = useSavedPlan();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (state.kind === 'loading') return <ListSkeleton rows={2} />;

  async function startFromSample() {
    setSaving(true);
    setFailed(false);
    const name = `${coach.firstName} ${coach.lastName}`.trim();
    try {
      await saveNewPlan(supabase, coach.workspaceId, sampleCoachingPlan(name ? `Coach ${name}` : coach.workspaceName, () => crypto.randomUUID()));
      // Stays 'saving' until the saved plan is read back and the page shows it.
      reload();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }
  return <PlansOverview plan={state.plan} onStart={() => void startFromSample()} saving={saving} failed={failed} />;
}

/** The page itself: the saved presentation's preview and Present, or the empty state. */
export function PlansOverview({ plan, onStart, saving, failed }: { plan: SavedPlan | null; onStart: () => void; saving: boolean; failed: boolean }) {
  return (
    <div className={styles.page}>
      <PageHeader title="Coaching Plans" subtitle="Present your packages and prices full screen, in a consultation." />
      {plan ? (
        <>
          <section className={styles.preview} aria-label="Saved presentation">
            {plan.doc.presentation.brand_name ? <p className={styles.previewBrand}>{plan.doc.presentation.brand_name}</p> : null}
            <p className={styles.previewHeadline}>{plan.doc.presentation.headline}</p>
            <ul className={styles.previewList}>
              {plan.doc.packages.map((p) => {
                const cents = priceColumns(p, plan.doc).map((c) => c.cents);
                return (
                  <li key={p.id} className={styles.previewChip}>
                    {p.name}
                    {cents.length > 0 ? ` · from ${formatPlanMoney(Math.min(...cents), plan.doc.presentation.currency)}` : ''}
                  </li>
                );
              })}
            </ul>
          </section>
          <div className={styles.actions}>
            <ButtonLink href="/plans/present" phSafe>
              Present
            </ButtonLink>
            <ButtonLink href="/plans/edit" variant="secondary" phSafe>
              Edit
            </ButtonLink>
          </div>
        </>
      ) : (
        <section className={styles.empty} aria-label="No presentation yet">
          <p>
            <strong>No coaching plans yet.</strong> Start from the sample (Essential, Complete and Elite with prices) and make it yours. It is saved to your workspace.
          </p>
          <Button onClick={onStart} pending={saving} phSafe>
            Start from sample
          </Button>
          {failed ? <ErrorText code="save_failed" /> : null}
        </section>
      )}
    </div>
  );
}
