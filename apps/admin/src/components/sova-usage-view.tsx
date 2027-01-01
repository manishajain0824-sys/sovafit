import Link from 'next/link';
import adminStyles from './admin.module.css';
import { PageHeader } from './page-header';
import { ResetTime, SovaBudgetNote } from './sova-stopped';
import styles from './sova-usage.module.css';
import { TestToggle } from './test-toggle';
import { nameOr } from '@/lib/admin-data';
import { budgetState, offSinceLabel, perUseLabel, sovaUsageTable, usd, utcDayLabel, utcMonthName, type SovaUsage } from '@/lib/sova-usage';
import { RetryButton } from './retry-button';

const n = (v: number) => v.toLocaleString('en-US');
const dollars = (micro: number) => usd(micro).replace('.00', '');

/** The line under every state but the error (drawing admin-usage-v2): how the numbers are made and what is kept. */
export function SovaUsageFoot({ usage }: { usage: Pick<SovaUsage, 'limits'> }) {
  const { coach_day, global_day, budget_micro_usd } = usage.limits;
  return (
    <p className={styles.foot}>
      Estimated: token counts × Claude Haiku 5.5 list prices (per million tokens: $0.10 in, $0.50 out, $0.01 cache read, $0.125
      cache write). Anthropic’s invoice is the real number. A use is one step Sova takes to answer; a question can take a few.
      Each coach has {coach_day} uses a day, everyone together {global_day}. Totals and the {dollars(budget_micro_usd)} bar always
      include test accounts. This page stores no questions or answers; only counts and cost per coach per day, deleted after 35
      days.
    </p>
  );
}

/** The whole page for one answer (null = couldn't load). Pure, so the states can be checked on made-up data. */
export function SovaUsageView({ usage, showTest, toggleHref, now }: { usage: SovaUsage | null; showTest: boolean; toggleHref: string; now: Date }) {

  const header = (
    <PageHeader title="Sova use" subtitle={`Cost of the coach assistant · ${utcDayLabel(now)} · this month, UTC`}>
      <div className={adminStyles.headerTools}>
        <TestToggle on={showTest} href={toggleHref} />
        <span className={styles.adminOnly}>ADMIN ONLY</span>
      </div>
    </PageHeader>
  );

  if (!usage) {
    return (
      <>
        {header}
        <div className={styles.panel}>
          <div className={styles.empty} role="alert">
            <p className={styles.emptyTitle}>Couldn’t load Sova use</p>
            <p>Check your connection and try again. Sova itself is not affected.</p>
            <RetryButton className={styles.button} />
          </div>
        </div>
      </>
    );
  }

  const budget = budgetState(usage);
  const table = sovaUsageTable(usage, showTest);
  const { coach_day: coachLimit, global_day: globalLimit } = usage.limits;

  return (
    <>
      {header}
      <div className={styles.stack}>
        <SovaBudgetNote usage={usage} tone={budget.tone} />

        <section className={styles.hero} aria-label="Spent this month">
          <div>
            <div className={styles.label}>Spent this month · {utcMonthName(usage.month)} (UTC)</div>
            <div className={styles.big}>
              <b>{usd(usage.spent_micro_usd)}</b>
              <span>of {dollars(usage.limits.budget_micro_usd)} budget · {budget.percent}%</span>
            </div>
            <div
              className={`${styles.meter} ${budget.tone === 'near' ? styles.meterNear : budget.tone === 'reached' ? styles.meterReached : ''}`}
              role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={budget.percent} aria-label="Share of the monthly budget spent"
            >
              <i style={{ width: `${budget.percent}%` }} />
            </div>
            <div className={styles.ticks}>
              <span>$0</span><span>$80: warning on this page</span><span>{dollars(usage.limits.budget_micro_usd)}: Sova stops</span>
            </div>
            <div className={styles.left}>
              {budget.tone === 'reached' ? (
                <>Budget reached · starts again <ResetTime iso={usage.resets_at} /></>
              ) : (
                <><b>{usd(budget.leftMicro)} left</b> · resets <ResetTime iso={usage.resets_at} /></>
              )}
            </div>
          </div>
          <div className={styles.tiles}>
            <div className={styles.tile}>
              <div className={styles.label}>Uses today</div>
              <div className={styles.tileNumber}>{n(table.total.today)}</div>
              <small>of {globalLimit} for all coaches</small>
            </div>
            <div className={styles.tile}>
              <div className={styles.label}>Uses this month</div>
              <div className={styles.tileNumber}>{n(table.total.uses)}</div>
              <small>all coaches</small>
            </div>
            <div className={styles.tile}>
              <div className={styles.label}>Per use</div>
              <div className={styles.tileNumber}>{perUseLabel(usage.spent_micro_usd, table.total.uses)}</div>
              <small>average, this month</small>
            </div>
          </div>
        </section>

        {table.empty ? (
          <div className={styles.panel}>
            <div className={styles.empty}>
              <p className={styles.emptyTitle}>No coach has used Sova yet</p>
              <p>
                {table.onNames.length === 0
                  ? 'Sova isn’t on for any coach yet.'
                  : `Sova is on for ${table.onNames.length === 1 ? '1 coach' : `${table.onNames.length} coaches`} (${table.onNames.join(', ')}).`}{' '}
                Uses and costs show here after their first question.
              </p>
              <Link href="/coaches" className={styles.button}>Go to Coaches</Link>
            </div>
          </div>
        ) : (
          <div className={styles.panel}>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th>COACH</th><th>SOVA</th><th>USES TODAY</th><th className={styles.r}>USES THIS MONTH</th><th className={styles.r}>EST. COST THIS MONTH</th></tr>
                </thead>
                <tbody>
                  {table.rows.map((c) => {
                    const note = [c.workspace_name, c.is_test ? 'test account' : null, c.sova_on ? null : offSinceLabel(c.off_since)].filter(Boolean).join(' · ');
                    const unused = c.month_uses === 0 && c.today === 0 && c.month_micro_usd === 0;
                    return (
                      <tr key={c.coach_id}>
                        <td>
                          <Link href={`/coaches/${c.coach_id}`} className={styles.coachLink}>{nameOr(c.name)}</Link>
                          {note ? <small>{note}</small> : null}
                        </td>
                        <td><span className={`${styles.chip} ${c.sova_on ? styles.chipOn : styles.chipOff}`}>{c.sova_on ? 'On' : 'Off'}</span></td>
                        {unused ? (
                          <td colSpan={3} className={styles.muted}>No use yet this month</td>
                        ) : (
                          <>
                            <td className={styles.num}>
                              {c.today} <span className={styles.muted}>of {coachLimit}</span>
                              {c.today >= coachLimit ? <span className={`${styles.chip} ${styles.chipLimit}`}>Daily limit reached</span> : null}
                            </td>
                            <td className={`${styles.num} ${styles.r}`}>{n(c.month_uses)}</td>
                            <td className={`${styles.num} ${styles.r}`}>{usd(c.month_micro_usd)}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                  {table.hiddenTest ? (
                    <tr>
                      <td colSpan={3}>Test accounts (hidden)<small>still counted in the totals and the {dollars(usage.limits.budget_micro_usd)} bar</small></td>
                      <td className={`${styles.num} ${styles.r}`}>{n(table.hiddenTest.uses)}</td>
                      <td className={`${styles.num} ${styles.r}`}>{usd(table.hiddenTest.micro)}</td>
                    </tr>
                  ) : null}
                  {table.removedMicro > 0 ? (
                    <tr>
                      <td colSpan={3}>Coaches since removed<small>their uses are gone; their cost stays in the month</small></td>
                      <td className={`${styles.num} ${styles.r}`}>—</td>
                      <td className={`${styles.num} ${styles.r}`}>{usd(table.removedMicro)}</td>
                    </tr>
                  ) : null}
                  <tr className={styles.total}>
                    <td colSpan={2}>All coaches</td>
                    <td className={styles.num}>{table.total.today} <span className={styles.muted}>of {globalLimit}</span></td>
                    <td className={`${styles.num} ${styles.r}`}>{n(table.total.uses)}</td>
                    <td className={`${styles.num} ${styles.r}`}>{usd(table.total.micro)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
        <SovaUsageFoot usage={usage} />
      </div>
    </>
  );
}

/** Skeleton in the real shape while the page loads. */
export function SovaUsageLoading({ now }: { now: Date }) {
  const bar = (w: number) => <span className={styles.sk} style={{ width: w }} />;
  return (
    <>
      <PageHeader title="Sova use" subtitle={`Cost of the coach assistant · ${utcDayLabel(now)} · this month, UTC`}>
        <div className={adminStyles.headerTools}><span className={styles.adminOnly}>ADMIN ONLY</span></div>
      </PageHeader>
      <div className={styles.stack} aria-busy="true" aria-label="Loading Sova use">
        <section className={styles.hero}>
          <div>
            <div className={styles.label}>Spent this month (UTC)</div>
            <div className={styles.big}><span className={`${styles.sk} ${styles.skTitle}`} /></div>
            <div className={styles.meter} />
            <div className={styles.ticks}><span>$0</span><span>$100</span></div>
          </div>
          <div className={styles.tiles}>
            {[0, 1, 2].map((i) => (
              <div key={i} className={styles.tile}>{bar(60)}<span className={styles.sk} style={{ width: 44, height: 20, marginTop: 8 }} /></div>
            ))}
          </div>
        </section>
        <div className={styles.panel}>
          <table className={styles.table}>
            <thead>
              <tr><th>COACH</th><th>SOVA</th><th>USES TODAY</th><th className={styles.r}>USES THIS MONTH</th><th className={styles.r}>EST. COST THIS MONTH</th></tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3, 4].map((i) => (
                <tr key={i}>
                  <td>{bar(120)}<span className={`${styles.sk} ${styles.skSmall}`} style={{ width: 90 }} /></td>
                  <td>{bar(34)}</td>
                  <td>{bar(70)}</td>
                  <td className={styles.r}><span className={styles.sk} style={{ width: 50, marginLeft: 'auto' }} /></td>
                  <td className={styles.r}><span className={styles.sk} style={{ width: 56, marginLeft: 'auto' }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
