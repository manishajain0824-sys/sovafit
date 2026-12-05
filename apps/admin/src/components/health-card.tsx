import { Panel } from './panel';
import { Pill } from './pill';
import { LocalTime } from './local-time';
import styles from './admin.module.css';
import {
  healthLabel,
  healthNote,
  healthStatusLabel,
  healthValueText,
  sortChecks,
  summarizeHealth,
  type HealthRun,
} from '@/lib/health-checks';
import { runHealthCheck } from '@/app/(admin)/overview/actions';

const TONE = { ok: 'lime', warn: 'tape', fail: 'red' } as const;

/** Today's health checks (the daily pg_cron run), worst first, with a Run now button for admins who can write. */
export function HealthCard({ run, stale, canRun }: { run: HealthRun | null; stale: boolean; canRun: boolean }) {
  const s = summarizeHealth(run);
  const title = run?.run_at ? `Health · ${s.fail} fail · ${s.warn} warn · ${s.ok} ok` : 'Health';
  return (
    <Panel title={title}>
      {run && run.checks.length > 0 ? (
        <div className={styles.healthList}>
          {sortChecks(run.checks).map((c) => {
            const note = healthNote(c);
            return (
              <div key={c.check_key} className={styles.healthItem}>
                <Pill tone={TONE[c.status]}>{healthStatusLabel(c.status)}</Pill>
                <span className={styles.healthText}>
                  <span className={styles.healthMain}>{healthLabel(c.check_key)}: {healthValueText(c)}</span>
                  {note ? <span className={styles.healthSub}>{note}</span> : null}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className={styles.empty}>No health check has run yet. It runs every day at 06:40 UTC.</p>
      )}
      <div className={styles.healthFoot}>
        <p className={styles.panelNote}>
          {run?.run_at ? <>Last run <LocalTime iso={run.run_at} kind="ago" />. </> : null}
          {stale && run?.run_at ? 'That is over 36 hours ago: the daily job may not be running.' : null}
        </p>
        {canRun ? (
          <form action={runHealthCheck}>
            <button type="submit" className={styles.linkButton}>Run now</button>
          </form>
        ) : null}
      </div>
    </Panel>
  );
}

/** Red banner at the top of the Overview when any check failed. */
export function HealthBanner({ run }: { run: HealthRun | null }) {
  const s = summarizeHealth(run);
  if (!s.banner) return null;
  return <div role="alert" className={styles.healthBanner}>{s.banner}</div>;
}
