import type { Metadata } from 'next';
import styles from '@/components/admin.module.css';
import { ActionStatus, ConfirmAction } from '@/components/confirm-dialog';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { Pill } from '@/components/pill';
import { TextField } from '@/components/ui';
import { requireAdmin } from '@/lib/admin';
import { fromJson } from '@/lib/admin-data';
import { canApprove, canFix, numbersLine, whyWaiting, type SharedFoodQueue } from '@/lib/shared-foods';
import { createServerSupabase } from '@/lib/supabase/server';
import { decideSharedFood } from './actions';

export const metadata: Metadata = { title: 'Shared foods' };

const FIELDS = [['kcal', 'Calories (kcal)'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)']] as const;

/** Foods people chose to share that failed a check, or that three people reported. Oldest first. */
export default async function SharedFoodsPage() {
  await requireAdmin('support');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_community_food_queue');
  if (error) throw new Error(`Could not load shared foods: ${error.message}`);
  const queue = fromJson<SharedFoodQueue>(data);

  return (
    <>
      <PageHeader title="Shared foods" subtitle="Foods that wait for a check before others see them. Who wrote or reported a food is not shown." />
      <ActionStatus>
        {queue.items.length === 0 ? (
          <Panel title="Nothing is waiting">
            <p className={styles.empty}>Foods that fail a check or are reported by three people show up here.</p>
          </Panel>
        ) : null}
        {queue.items.map((f) => {
          const act = (action: 'approve' | 'fix' | 'delete') => decideSharedFood.bind(null, f.kind, f.id, action);
          return (
            <Panel key={`${f.kind}-${f.id}`} title={f.name}>
              <div>
                <Pill tone={f.kind === 'held' ? 'tape' : 'red'}>{f.kind === 'held' ? 'Waiting for a check' : 'Hidden after reports'}</Pill>
              </div>
              <ul className={styles.lines}>
                <li>{numbersLine(f)}, per 100 g</li>
                <li>Barcode {f.barcode}</li>
                {whyWaiting(f).map((w) => <li key={w}><b>{w}</b></li>)}
                {f.shared ? <li>Shared now: {f.shared.name}, {numbersLine(f.shared)}</li> : null}
                <li className={styles.muted}>Since <LocalTime iso={f.since} kind="date" /></li>
              </ul>
              <div className={styles.filters}>
                {canApprove(f.reasons) ? (
                  <ConfirmAction label="Approve" title="Share this food as it is?" confirmLabel="Approve" action={act('approve')}>
                    <p>Anyone who scans the barcode finds {f.name}.{f.shared ? ' It replaces the one shared now.' : ''}</p>
                  </ConfirmAction>
                ) : null}
                {canFix(f.reasons) ? (
                  <ConfirmAction label="Fix" title="Fix and share this food" confirmLabel="Fix and share" action={act('fix')}>
                    <TextField label="Name" name="name" defaultValue={f.name} maxLength={80} required autoComplete="off" />
                    {FIELDS.map(([key, label]) => <TextField key={key} label={`${label} per 100 g`} name={key} defaultValue={String(f[key])} inputMode="decimal" required autoComplete="off" />)}
                  </ConfirmAction>
                ) : null}
                <ConfirmAction label="Delete" title="Delete this shared food?" confirmLabel="Delete" action={act('delete')}>
                  <p>Nobody else sees it. The person who typed it in keeps their own copy.</p>
                </ConfirmAction>
              </div>
            </Panel>
          );
        })}
        {queue.total > queue.items.length ? <p className={styles.panelNote}>Showing the {queue.items.length} oldest of {queue.total}.</p> : null}
      </ActionStatus>
    </>
  );
}
