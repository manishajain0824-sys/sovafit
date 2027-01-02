'use client';

import Link from 'next/link';
import { metricsTabHref } from '@/lib/metrics-paths';
import layout from '@/components/ui/layout.module.css';
import { useState, type ComponentProps } from 'react';
import {
  OVERVIEW_PERIODS,
  OVERVIEW_PERIOD_LABELS,
  METRICS,
  ageLabel,
  ageOn,
  bodyOverview,
  displayValue,
  formatMetric,
  formatMetricChange,
  formatPlainDay,
  formatShortDate,
  flagChangeNotice,
  fromKg,
  latestUpdates,
  localDateOf,
  metricChartView,
  metricDayNote,
  PERIOD_DAYS,
  trainingSummary,
  type ClientUpdate,
  type IsoDate,
  type OverviewMetric,
  type OverviewPeriod,
  type TrackedCount,
  type Units,
} from '@caltracker/shared';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { ButtonLink, Card } from '@/components/ui';
import { CardIcon } from '@/components/ui/card-icon';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import type { ClientOverview, OverviewEvent } from '@/lib/client-overview';
import { UPDATES_SHOWN } from '@/lib/client-overview';
import { MetricChart } from '@/components/charts/metric-chart';
import { useNowMinute } from './use-now';
import { useUrlChoice } from '@/lib/url-state';
import styles from '../client-page.module.css';

/** A plain calendar date as "Sat 31 Oct" (same text on the server and in Safari). */
const dayText = (d: IsoDate) => formatPlainDay(d);

function Tracked({ label, count }: { label: string; count: TrackedCount }) {
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      {/* The notes sit inside the <dd>, so the list holds only dt/dd pairs. */}
      <dd>
        {count.tracked}
        <span className={styles.statUnit}> of {count.planned} tracked</span>
        {count.planned > 0 ? (
          <span className={styles.progressTrack} aria-hidden="true">
            <span style={{ width: `${Math.min(100, Math.round((count.tracked / count.planned) * 100))}%` }} />
          </span>
        ) : null}
        {count.added > 0 ? <span className={styles.statNote}>+{count.added} added by the client</span> : null}
      </dd>
    </div>
  );
}

/**
 * A card's title row as one link (title, an optional note such as "All time", and a chevron), so the whole row opens
 * the page behind the card. The card holds no second link to the same place.
 */
function CardHeadLink({ href, id, title, note, icon }: { href: string; id: string; title: string; note?: string; icon: ComponentProps<typeof CardIcon>['name'] }) {
  return (
    // No prefetch: the client page opens its own tabs in place (app/(coach-shell)/client-shell), nothing to fetch.
    <Link href={href} prefetch={false} className={styles.cardHeadLink} data-card-head="">
      <CardIcon name={icon} />
      <span data-card-title="">
        <h2 id={id} className={styles.heading}>{title}</h2>
        {note ? <span className={styles.caption}>{note}</span> : null}
      </span>
      <ChevronIcon direction="right" />
    </Link>
  );
}

export function TrainingCard({ data, today }: { data: ClientOverview; today: IsoDate }) {
  const s = trainingSummary(data.workouts, data.addedFinishedAt.map((at) => localDateOf(at)), today);
  // Nothing ever planned or added: one line instead of three empty boxes (the Today card above has "+ Add workout").
  const none = data.workouts.length === 0 && data.addedFinishedAt.length === 0;
  return (
    <Card className={styles.card} aria-labelledby="training-heading">
      <CardHeadLink href={`/clients/${data.clientId}/training`} id="training-heading" title="Training" icon="training" />
      {none ? (
        <p className={styles.caption}>No workouts yet.</p>
      ) : (
      <dl className={styles.stats}>
        <Tracked label="Last 7 days" count={s.last7} />
        <Tracked label="Last 30 days" count={s.last30} />
        <div className={`${styles.stat} ${styles.statLine}`}>
          <dt>Next week</dt>
          <dd>{s.nextWeek > 0 ? `${s.nextWeek} planned` : 'Not assigned yet'}</dd>
        </div>
      </dl>
      )}
    </Card>
  );
}

export function HighlightsCard({ data, units }: { data: ClientOverview; units: Units }) {
  // The title row opens the client's bests and stickers (on the Training tab).
  const h = data.highlights;
  const lifted = Math.round(fromKg(h.volumeKg, units)).toLocaleString('en-GB');
  return (
    <Card className={styles.card} aria-labelledby="highlights-heading">
      <CardHeadLink href={`/clients/${data.clientId}/training#bests-heading`} id="highlights-heading" title="Highlights" note="All time" icon="highlights" />
      <dl className={styles.stats}>
        <div className={`${styles.stat} ${styles.statWide}`}>
          <dt>Weight lifted</dt>
          <dd>
            <span className={styles.statBig}>{lifted}</span>
            <span className={styles.statUnit}> {units}</span>
            <span className={styles.statNote}>{h.workouts === 1 ? '1 workout' : `${h.workouts} workouts`} finished.</span>
          </dd>
        </div>
        <div className={styles.stat}>
          <dt>Stickers</dt>
          <dd>{h.stickers}</dd>
        </div>
        <div className={styles.stat}>
          <dt>Personal bests</dt>
          <dd>{h.personalBests}</dd>
        </div>
      </dl>
    </Card>
  );
}

const SHORT_LABEL: Record<OverviewMetric, string> = { weight_kg: 'Weight', body_fat_pct: 'Body fat', smm_kg: 'Muscle mass' };

export function BodyMetricsCard({ data, units, today, readOnly }: { data: ClientOverview; units: Units; today: IsoDate; readOnly: boolean }) {
  // Kept in the address (?period=), so a reload or Back to Overview keeps it.
  const [period, setPeriod] = useUrlChoice<OverviewPeriod>('period', OVERVIEW_PERIODS, '4w');
  const [chosen, setChosen] = useState<OverviewMetric>('weight_kg');
  const metrics = bodyOverview(data.scans, period, today);
  const shown = metrics.find((m) => m.key === chosen)!;
  const periodId = 'body-period';
  // The chart takes every reading of the measure; the shared rule picks the period and averages.
  const chart = metricChartView({
    readings: data.readings.flatMap((r) => (r.metricKey === chosen ? [{ date: r.measuredOn, value: r.value, note: metricDayNote(r.measuredOn, today) }] : [])),
    range: period === '1y' ? '1y' : period === 'all' ? 'all' : '3m',
    days: PERIOD_DAYS[period],
    today,
    format: (v) => formatMetric(chosen, v, units),
    compact: true,
  });
  const logHref = `${metricsTabHref(data.clientId)}?sheet=log-metric`;
  // The grey "Add"-style button (as on Clients' "Assign"); not for a past client.
  const logMetric = readOnly ? null : (
    <ButtonLink href={logHref} prefetch={false} variant="quiet" size="compact" className={cx(styles.cardAction, styles.logMetricBelow)}>
      + Log metric
    </ButtonLink>
  );
  return (
    <Card className={styles.card} aria-labelledby="body-heading">
      {/* A phone has "+ Log metric" on the title row (approved 1 Jan 2027); from 600 px this wrapper is not a box. */}
      <div className={styles.bodyHead}>
        <CardHeadLink href={metricsTabHref(data.clientId)} id="body-heading" title="Body metrics" icon="body" />
        {readOnly ? null : (
          <ButtonLink href={logHref} prefetch={false} variant="quiet" size="compact" className={styles.headLogMetric}>
            + Log metric
          </ButtonLink>
        )}
      </div>
      {data.scans.length === 0 ? (
        <div className={styles.emptyRow}>
          <p className={styles.caption}>Nothing logged yet.</p>
          {logMetric}
        </div>
      ) : (
        <>
          {/* The period only matters once there is something to chart (4 weeks to start with). */}
          <div className={styles.periodRow}>
            <label htmlFor={periodId} className={styles.caption}>Period</label>
            <select id={periodId} className={styles.periodSelect} value={period} onChange={(e) => setPeriod(e.target.value as OverviewPeriod)}>
              {OVERVIEW_PERIODS.map((p) => (
                <option key={p} value={p}>{OVERVIEW_PERIOD_LABELS[p]}</option>
              ))}
            </select>
          </div>
          <ul className={styles.metrics} aria-label="Pick a measure to chart">
            {metrics.map((m) => (
              <li key={m.key}>
                <button
                  type="button"
                  className={styles.metric}
                  aria-pressed={m.key === chosen}
                  onClick={() => setChosen(m.key)}
                >
                  {/* The visible text is the button's name (no aria-label, so speech and screen readers agree). */}
                  <span className={styles.metricLabel}>{SHORT_LABEL[m.key]}</span>
                  <span className={styles.metricValue}>{m.latest ? formatMetric(m.key, m.latest.value, units) : <><span aria-hidden="true">–</span><span className={layout.srOnly}>not measured</span></>}</span>
                  <span className={styles.metricChange}>
                    {m.change !== null ? (
                      <>
                        {formatMetricChange(m.key, m.change, units)}
                        <span className={layout.srOnly}> over {OVERVIEW_PERIOD_LABELS[period].toLowerCase()}</span>
                      </>
                    ) : ' '}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {shown.points.length >= 2 ? (
            <div className={styles.chart}>
              <MetricChart
                key={`${shown.key}-${period}`}
                view={chart}
                title={`${METRICS[shown.key].label}, ${OVERVIEW_PERIOD_LABELS[period].toLowerCase()}`}
                suffix={shown.key === 'body_fat_pct' ? '%' : units}
                toShown={(v) => displayValue(shown.key, v, units)}
                axisText={(v) => String(v)}
                minStep={0.1}
                compact
              />
            </div>
          ) : (
            <p className={styles.caption}>
              {shown.latest
                ? `Not enough ${METRICS[shown.key].label.toLowerCase()} entries in this period for a trend. Latest: ${formatShortDate(shown.latest.date, today)}.`
                : `No ${METRICS[shown.key].label.toLowerCase()} yet.`}
            </p>
          )}
          {logMetric ? <div className={styles.cardActions}>{logMetric}</div> : null}
        </>
      )}
    </Card>
  );
}

function updateOf(e: OverviewEvent, firstName: string, clientId: string, units: Units): ClientUpdate {
  switch (e.kind) {
    case 'workout':
      return {
        id: e.id,
        kind: 'workout',
        at: e.at,
        text: `${e.byCoach ? 'You' : firstName} logged ${e.name}${e.plannedOn ? ` for ${dayText(e.plannedOn)}` : ''}`,
        href: `/clients/${clientId}/logs/${e.id.slice('log-'.length)}`,
      };
    case 'scan':
      return e.source === 'client'
        ? { id: e.id, kind: 'weight', at: e.at, text: `${firstName} logged their weight${e.weightKg !== null ? `: ${formatMetric('weight_kg', e.weightKg, units)}` : ''}` }
        : { id: e.id, kind: 'scan', at: e.at, text: `Body scan added for ${dayText(e.measuredOn)}`, href: metricsTabHref(clientId) };
    case 'sticker':
      return { id: e.id, kind: 'sticker', at: e.at, text: `${firstName} earned the ${e.name} sticker` };
    case 'task':
      // The coach's in-app notice of a ticked task (board TK3 note 4).
      return { id: e.id, kind: 'task', at: e.at, text: `${firstName} did: ${e.title}`, href: '#tasks-heading' };
    case 'form':
      return {
        id: e.id,
        kind: 'form',
        at: e.at,
        text: `${firstName} sent “${e.name}”${e.flagCount > 0 ? ` · ${e.flagCount} to follow up` : ''}`,
        href: `/clients/${clientId}/forms/${e.formId}`,
      };
    case 'flag':
      return {
        id: e.id,
        kind: 'flag',
        at: e.at,
        text: `${flagChangeNotice(firstName, e.flag, e.change)}${e.clientNote.trim() ? ` · “${e.clientNote.trim()}”` : ''}`,
        href: `/clients/${clientId}/limitations`,
      };
  }
}

export function UpdatesCard({ data, units }: { data: ClientOverview; units: Units }) {
  const now = useNowMinute();
  const updates = latestUpdates(
    data.events.map((e) => updateOf(e, data.firstName, data.clientId, units)),
    UPDATES_SHOWN,
  );
  return (
    <Card className={styles.card} aria-labelledby="updates-heading">
      <div data-card-head="">
        <CardIcon name="updates" />
        <h2 id="updates-heading" className={styles.heading}>Updates</h2>
      </div>
      {updates.length === 0 ? (
        <p className={styles.caption}>Nothing yet. Workouts, scans, stickers, done tasks, forms and injuries the client adds appear here.</p>
      ) : (
        <ul className={styles.feed}>
          {updates.map((u) => (
            <li key={u.id} className={styles.feedItem}>
              <span className={styles.feedText}>{u.href ? <Link href={u.href} prefetch={false}>{u.text}</Link> : u.text}</span>
              <time className={styles.feedAge} dateTime={u.at} title={new Date(u.at).toISOString()}>
                {now ? ageLabel(u.at, now) : ''}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The client's local time ("4:30 pm, Dubai time"), or null when their zone isn't known. */
function localTime(now: Date, timeZone: string): string | null {
  try {
    const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
    const city = timeZone.split('/').at(-1)!.replace(/_/g, ' ');
    return `${time} · ${city} (${timeZone})`;
  } catch {
    return null;
  }
}

export function ProfileCard({ data }: { data: ClientOverview }) {
  const now = useNowMinute();
  const { email, timeZone, joinedAt, dateOfBirth } = data.profile;
  // Every profile starts on UTC until the phone sets the client's own zone, so UTC means "not set yet".
  const zone = timeZone && timeZone !== 'UTC' ? timeZone : null;
  const coachZone = now ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
  const time = now && zone ? localTime(now, zone) : null;
  return (
    <Card className={styles.card} aria-labelledby="profile-heading">
      <div data-card-head="">
        <CardIcon name="profile" />
        <h2 id="profile-heading" className={styles.heading}>Profile</h2>
      </div>
      <dl className={styles.facts}>
        <dt>Email</dt>
        <dd>{email ? <a href={`mailto:${email}`}>{email}</a> : 'Not known'}</dd>
        <dt>Local time</dt>
        <dd>
          {!zone ? 'Time zone not set yet (it updates when they open the app)' : time ?? ''}
          {zone && coachZone === zone ? <span className={styles.caption}> · same as yours</span> : null}
        </dd>
        <dt>Age</dt>
        <dd data-testid="client-age">
          {dateOfBirth ? (
            now ? `${ageOn(dateOfBirth, localDateOf(now))} years` : ''
          ) : (
            <span className={styles.caption}>No date of birth yet (they can add it in the app)</span>
          )}
        </dd>
        {joinedAt ? (
          <>
            <dt>Joined</dt>
            <dd><LocalDate iso={joinedAt} /></dd>
          </>
        ) : null}
      </dl>
    </Card>
  );
}
