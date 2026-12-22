'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { localToday, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { assignSummary, passedStartProblems } from '@/lib/meal-plan-builder';
import type { PlanDetail } from '@/lib/meal-plans';
import { assignMealPlan } from './actions';
import styles from './plans.module.css';

const WEEKS = [1, 2, 3, 4, 6, 8, 12, 26] as const;
const FIT_LABEL = { fits: 'Fits', check: 'Check', below: 'Below minimum', none: '' } as const;

/**
 * Assign a plan to clients (mockup 4). Each picked client shows how the plan fits their own targets. A day under their
 * minimum, or off their target by more than 10%, only warns ("You can still assign."): it never blocks. Assigning
 * shares the plan's recipes with the clients picked, and ends any plan they are already on.
 */
export function AssignDialog({ plan, preselect, onClose }: { plan: PlanDetail; workspaceId?: string; preselect: string | null; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(preselect && preselect !== '1' ? [preselect] : []));
  const [startsOn, setStartsOn] = useState(() => localToday(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [weeks, setWeeks] = useState(plan.cycleWeeks > 4 ? plan.cycleWeeks : 4);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [done, setDone] = useState<{ assigned: number; shared: number } | null>(null);

  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const start = passedStartProblems(startsOn, plan.clients.filter((c) => picked.has(c.id)), new Date(), undefined, viewerZone);
  const passed = new Map(start.problems.map((p) => [p.clientId, p.message]));

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function assign() {
    setPending(true);
    setError(null);
    const out = await assignMealPlan(plan.id, [...picked], startsOn, weeks);
    setPending(false);
    if (!out.ok) return setError(out.code);
    setDone({ assigned: out.assigned, shared: out.shared });
    router.refresh();
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-assign"
      title="Assign to clients"
      titleSafe
      subtitle={plan.name}
      onClose={onClose}
      busy={pending}
      size="medium"
      stackFooterOnPhone
      footer={
        done ? (
          <Button onClick={() => void ref.current?.close()} data-testid="assign-done" phSafe>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Cancel</Button>
            <Button onClick={() => void assign()} pending={pending} disabled={picked.size === 0 || passed.size > 0} disabledReason={picked.size === 0 ? 'Pick at least one client' : 'Pick a start date that has not passed for every client'} data-testid="assign-confirm" phSafe>
              {picked.size > 1 ? `Assign to ${picked.size} clients` : 'Assign'}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p role="status" data-testid="assign-result">
          {done.assigned === 1 ? 'Assigned to 1 client.' : `Assigned to ${done.assigned} clients.`}
          {done.shared > 0 ? ` ${done.shared === 1 ? '1 recipe was' : `${done.shared} recipes were`} shared with them.` : ''}
        </p>
      ) : (
        <>
          <div className={styles.row2}>
            <label className={styles.field}>
              <span className={styles.label}>Starts</span>
              <input className={styles.input} type="date" value={startsOn} min={start.minDate} onChange={(e) => setStartsOn(e.target.value)} aria-label="Start date" />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>For</span>
              <select className={styles.select} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} aria-label="Number of weeks">
                {WEEKS.map((w) => <option key={w} value={w}>{w === 1 ? '1 week' : `${w} weeks`}</option>)}
              </select>
            </label>
          </div>
          {plan.clients.length === 0 ? <p className={styles.hint}>No clients yet.</p> : (
            <ul className={styles.pickList} aria-label="Clients">
              {plan.clients.map((c) => {
                const s = picked.has(c.id) ? assignSummary(plan.totals, { calories: c.calories, minCalories: c.minCalories }, c.firstName) : null;
                return (
                  <li key={c.id} className={styles.pick}>
                    <div className={styles.pickTop}>
                      <label>
                        <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} data-testid="assign-client" />
                        <span className={styles.pickName}>{c.name}</span>
                      </label>
                      {s && s.state !== 'none' ? <span className={cx(styles.fitChip, s.state === 'fits' ? styles.fitOk : s.state === 'check' ? styles.fitCheck : styles.fitBelow)}>{FIT_LABEL[s.state]}</span> : null}
                    </div>
                    {c.onPlan ? <span className={styles.hint}>On {c.onPlan} now. Assigning ends it.</span> : null}
                    {passed.has(c.id) ? <ErrorText code="meal_plan_invalid" safe={false}>{passed.get(c.id)}</ErrorText> : null}
                    {s ? s.lines.map((l) => <span key={l} className={styles.hint} data-testid="assign-line">{l}</span>) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {plan.recipes.length > 0 ? (
            <div className={styles.note} data-testid="assign-share-note">
              <strong>Recipes will be shared</strong>
              <span className={styles.hint}>These recipes are shared with the clients you pick so they can log them:</span>
              <ul className={styles.sharedList}>{plan.recipes.map((r) => <li key={r} className={styles.hint}>{r}</li>)}</ul>
            </div>
          ) : null}
          {error ? <ErrorText code={error} /> : null}
        </>
      )}
    </AdaptiveDialog>
  );
}
