'use client';

import { useState } from 'react';
import { BMR_METHOD_NAMES, goalChangeSummary, groupNumber, planOn } from '@caltracker/shared';
import { Button, ButtonLink, Card, Chip, ErrorText, type FieldError } from '@/components/ui';
import { EditCaloriesDrawer } from '@/app/(coach)/nutrition/plans/edit-calories-drawer';
import planStyles from '@/app/(coach)/nutrition/plans/plans.module.css';
import { cx } from '@/components/ui/cx';
import { calorieFigures, weeklyRow } from '@/lib/client-calories';
import { reviewGoalChange } from '@/app/(coach)/calculators/macro-actions';
import { failureCode } from '@/lib/action-errors';
import type { GoalHistoryRow, NutritionTabData } from '@/lib/nutrition';
import { useAfterAction } from '@/lib/page-refresh';
import { foodNotesReminder } from '@/lib/food-notes-view';
import { planSummary } from '@/lib/week-plan-editor';
import styles from './nutrition.module.css';
import weekStyles from './week-plan.module.css';
import { EnergyCard } from './energy-card';
import { FoodNotesCard } from './food-notes-card';
import { MealPlanSection } from './meal-plan-section';
import { WeekPlanEditor } from './week-plan-editor';
import { WordingEditor } from './wording-editor';

const ROWS = [
  { key: 'calories', label: 'Calories', unit: ' kcal' },
  { key: 'protein', label: 'Protein', unit: ' g' },
  { key: 'carbs', label: 'Carbs', unit: ' g' },
  { key: 'fat', label: 'Fat', unit: ' g' },
] as const;

const fmt = (v: number | null, unit: string) => (v === null ? '—' : `${groupNumber(Math.round(v))}${unit}`);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const KIND_LABEL = { calculation: 'Sent calculation', coach_edit: 'Coach edit', client_edit: 'Client edit', restore: 'Restored coach goal' } as const;

function statusOf(h: GoalHistoryRow, latestCoachId: string | null) {
  if (h.kind === 'client_edit') {
    if (h.review === null) return <Chip tone="warning">Waiting for you</Chip>;
    return <Chip tone="neutral">{h.review === 'kept' ? 'Kept' : h.review === 'restored' ? 'Restored' : 'Replaced'}</Chip>;
  }
  return h.id === latestCoachId ? <Chip tone="success">Sent</Chip> : <Chip tone="neutral">Replaced</Chip>;
}

function changeText(h: GoalHistoryRow): string {
  const lines = goalChangeSummary(h.kind === 'client_edit' ? h.before : null, h.after);
  return h.kind === 'client_edit' ? lines.join(' · ') || 'No change' : `${KIND_LABEL[h.kind]}: ${lines.join(' · ')}`;
}

/**
 * Client profile › Nutrition (N1): the coach's numbers next to the active goal (changed rows marked), Keep / Restore when
 * the client changed them, and the goal history (who changed what, the note, the method). Nothing is overwritten.
 */
export function NutritionView({ clientId, firstName, data, readOnly }: { clientId: string; firstName: string; data: NutritionTabData; readOnly: boolean }) {
  const after = useAfterAction();
  const [pending, setPending] = useState<'keep' | 'restore' | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  // The Energy card's Edit: the temporary calorie weeks the Edit calories drawer opens on.
  const [stretchId, setStretchId] = useState<string | null>(null);
  const { active, coach, history, pendingChangeId } = data;
  const figures = data.energy ? calorieFigures(data.energy) : null;
  const activeBase = active && active.calories !== null && active.protein !== null && active.carbs !== null && active.fat !== null ? { calories: active.calories, protein: active.protein, carbs: active.carbs, fat: active.fat } : null;
  const latestCoachId = history.find((h) => h.byRole === 'coach')?.id ?? null;
  const pendingRow = history.find((h) => h.id === pendingChangeId) ?? null;
  // What Restore puts back: the coach's newest numbers, else what the client started from (the oldest waiting edit).
  const firstPending = [...history].reverse().find((h) => h.kind === 'client_edit' && h.review === null) ?? null;
  const restoreKcal = coach ? coach.calories : (firstPending?.before?.calories ?? null);

  async function review(action: 'keep' | 'restore') {
    if (!pendingChangeId) return;
    setPending(action);
    setError(null);
    try {
      const r = await reviewGoalChange(pendingChangeId, action);
      if (!r.ok) setError({ code: r.code });
      await after();
    } catch (e) {
      setError({ code: failureCode(e, 'goal_review_failed') });
    } finally {
      setPending(null);
    }
  }

  const name = firstName || 'The client';
  const reminder = data.foodNotes ? foodNotesReminder(data.foodNotes.row) : null;
  return (
    <div className={styles.tab}>
      <FoodNotesCard clientId={clientId} firstName={firstName} notes={data.foodNotes} readOnly={readOnly} loadFailed={data.foodNotesError} />
      <Card className={styles.card}>
        <div className={styles.head}>
          <h2 className={styles.heading}>Goals</h2>
          {pendingRow ? <Chip tone="warning">Changed by {name.toLowerCase() === 'the client' ? 'client' : name} {day(pendingRow.createdAt)}</Chip> : null}
          <span className={styles.spacer} />
          {!readOnly ? (
            <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" phSafe>
              Recalculate
            </ButtonLink>
          ) : null}
        </div>
        {!active ? (
          <p className={styles.muted}>No goal yet. Use the macro calculator to work one out and send it to {firstName || 'the client'}.</p>
        ) : (
          <div className={styles.compare} role="table" aria-label="Coach calculation and active goal">
            <div role="row" className={styles.compareRow}>
              <span role="columnheader" className={styles.hd} />
              <span role="columnheader" className={styles.hd}>
                Coach {coach ? `· ${day(coach.at)}` : ''}
              </span>
              <span role="columnheader" className={styles.hd}>
                Active now
              </span>
            </div>
            {ROWS.map((r) => {
              const c = coach ? coach[r.key] : null;
              const a = active[r.key];
              const changed = coach !== null && c !== a;
              return (
                <div role="row" key={r.key} className={styles.compareRow}>
                  <span role="rowheader">{r.label}</span>
                  <span role="cell">{fmt(c, r.unit)}</span>
                  <span role="cell" className={changed ? styles.changed : undefined}>
                    {fmt(a, r.unit)}
                    {changed && c !== null && a !== null ? ` (${a > c ? '+' : '−'}${groupNumber(Math.abs(Math.round(a - c)))})` : ''}
                  </span>
                </div>
              );
            })}
            {active.minCalories !== null ? <p className={styles.muted}>Lowest {firstName || 'the client'} can set: {groupNumber(active.minCalories)} kcal.</p> : null}
          </div>
        )}
        {pendingRow && !readOnly ? (
          <div className={styles.review}>
            <p className={styles.reviewText}>
              {name} changed their goal: {changeText(pendingRow)}
            </p>
            {pendingRow.note ? <p className={styles.reviewNote}>“{pendingRow.note}”</p> : null}
            <div className={styles.actions}>
              <Button variant="primary" size="compact" pending={pending === 'keep'} disabled={pending !== null} onClick={() => void review('keep')} phSafe>
                Keep
              </Button>
              {restoreKcal !== null ? (
                <Button variant="secondary" size="compact" pending={pending === 'restore'} disabled={pending !== null} onClick={() => void review('restore')} phSafe>
                  Restore {groupNumber(restoreKcal)}
                </Button>
              ) : null}
            </div>
            {error ? <ErrorText code={error.code} /> : null}
          </div>
        ) : null}
      </Card>
      {reminder && data.foodNotes ? (
        <p className={styles.muted}>
          {reminder} · from Food notes, updated {day(data.foodNotes.updatedAt).replace(/ \d{4}$/, '')}
        </p>
      ) : null}

      {data.energy ? <EnergyCard clientId={clientId} firstName={firstName} data={data.energy} readOnly={readOnly} onEditStretch={setStretchId} /> : null}
      {stretchId !== null && data.energy && !readOnly ? (
        // The drawer's look (its calories card, its phone columns) is written for the meal plan page's own box.
        <div className={cx(planStyles.page, planStyles.drawerHost)} data-testid="calories-drawer-host">
          <EditCaloriesDrawer
            clientId={clientId}
            firstName={name}
            goal={active?.calories ?? null}
            protein={active?.protein ?? null}
            carbs={active?.carbs ?? null}
            fat={active?.fat ?? null}
            figures={calorieFigures(data.energy)}
            weekly={weeklyRow(planOn(data.energy.plans, data.energy.today))}
            stretchId={stretchId}
            onStretchesChanged={() => void after()}
            onSaved={() => void after()}
            onClose={() => setStretchId(null)}
          />
        </div>
      ) : null}
      <MealPlanSection clientId={clientId} firstName={firstName} data={data.mealPlan} readOnly={readOnly} />

      {!readOnly && active && active.calories !== null && active.protein !== null && active.carbs !== null && active.fat !== null ? (
        <div id="week-plan" className={styles.anchor}>
        <WeekPlanEditor
          clientId={clientId}
          firstName={firstName}
          base={{ calories: active.calories, protein: active.protein, carbs: active.carbs, fat: active.fat }}
          minCalories={active.minCalories}
          maintenance={figures?.maintenance ?? null}
          weightKg={figures?.weightKg ?? null}
          plans={data.plans}
          week={data.week}
          reminder={data.reminder}
        />
        </div>
      ) : null}

      {!readOnly && active ? (
        <WordingEditor
          clientId={clientId}
          firstName={firstName}
          wording={data.wording}
          direction={history.find((h) => h.calculation)?.calculation?.direction ?? null}
        />
      ) : null}

      {data.plans.length > 0 ? (
        <Card className={styles.card}>
          <h2 className={styles.heading}>Plan history</h2>
          <ul className={weekStyles.hist}>
            {data.plans.map((p) => (
              <li key={p.id}>
                <span className={weekStyles.histMain}>{planSummary(p, activeBase)}</span>
                <span className={styles.muted}>
                  From {day(p.effectiveFrom)} · {p.byName}
                  {p.note ? ` · “${p.note}”` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className={styles.card}>
        <h2 className={styles.heading}>Goal history</h2>
        {history.length === 0 ? (
          <p className={styles.muted}>Every change to {firstName ? `${firstName}’s` : 'the'} goal shows here: who changed what, and why.</p>
        ) : (
          <div className={styles.historyWrap}>
            <table className={styles.history}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">By</th>
                  <th scope="col">Change</th>
                  <th scope="col">Note / method</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{day(h.createdAt)}</td>
                    <td>{h.byName}</td>
                    <td>{changeText(h)}</td>
                    <td>
                      {h.note ? `“${h.note}”` : ''}
                      {h.calculation ? `${h.note ? ' · ' : ''}${methodLine(h.calculation)}` : ''}
                    </td>
                    <td>{statusOf(h, latestCoachId)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function methodLine(c: NonNullable<GoalHistoryRow['calculation']>): string {
  const goal = c.direction === 'maintain' ? 'maintain' : `${c.direction} ${c.rateLbPerWeek} lb/wk`;
  return `${BMR_METHOD_NAMES[c.method]} · ${goal}`;
}
