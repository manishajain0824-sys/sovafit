import { Panel } from './panel';
import { Pill } from './pill';
import { LocalTime } from './local-time';
import styles from './admin.module.css';
import {
  healthLabel,
  healthNote,
  healthPill,
  healthValueText,
  sortChecks,
  summarizeHealth,
  type HealthRun,
} from '@/lib/health-checks';
import { HealthRunButton } from './health-run-button';

/**
 * Today's health checks (the daily pg_cron run): the counts in the heading, the list (worst first) folded away until
 * opened, and Last run + Run now (admins who can write) always visible.
 */
export function HealthCard({ run, stale, canRun }: { run: HealthRun | null; stale: boolean; canRun: boolean }) {
  const s = summarizeHealth(run);
  const title = run?.run_at ? `Daily check · ${s.fail} failed · ${s.warn} warnings · ${s.ok} fine` : 'Daily check';
  return (
    <Panel title={title}>
      {run && run.checks.length > 0 ? (
        // Collapsed by default: the heading already counts failed / warnings / fine, and a failure also shows the red
        // banner at the top. Last run and Run now stay outside, so they work while it is closed.
        <details className={styles.healthDetails}>
          <summary className={styles.healthSummary}>
            <svg className={styles.healthChevron} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              <span className={styles.whenClosed}>Show</span>
              <span className={styles.whenOpen}>Hide</span> the {run.checks.length} checks
            </span>
          </summary>
          <div className={styles.healthList}>
            {sortChecks(run.checks).map((c) => {
              const note = healthNote(c);
              const pill = healthPill(c);
              return (
                <div key={c.check_key} className={styles.healthItem}>
                  <Pill tone={pill.tone}>{pill.label}</Pill>
                  <span className={styles.healthText}>
                    <span className={styles.healthMain}>{healthLabel(c.check_key)}: {healthValueText(c)}</span>
                    {note ? <span className={styles.healthSub}>{note}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
        </details>
      ) : (
        <p className={styles.empty}>No daily check has run yet. It runs every day at <LocalTime iso="2026-01-01T06:40:00Z" kind="zoned" />.</p>
      )}
      <div className={styles.healthFoot}>
        <p className={styles.panelNote}>
          {run?.run_at ? <>Last run <LocalTime iso={run.run_at} kind="ago" />. </> : null}
          {stale && run?.run_at ? 'That is over 36 hours ago: the daily job may not be running.' : null}
        </p>
        {canRun ? (
        <HealthRunButton />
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
