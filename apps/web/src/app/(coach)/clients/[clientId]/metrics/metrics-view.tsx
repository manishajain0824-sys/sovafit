'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import {
  METRIC_RANGE_LABELS,
  formatMetricDelta,
  isAppleHealthOnlyKey,
  isMetricTileKey,
  metricEntryMeta,
  metricScopeChip,
  metricSummary,
  metricToDisplay,
  metricValueParts,
  resolveMetricLayout,
  shownMetricTiles,
  type AnyMetricDefinition,
  type CustomMetricRecord,
  type MetricEntry,
  type MetricRange,
  type MetricSummary,
  type MetricTileKey,
  type Units,
} from '@caltracker/shared';
import { Sparkline } from '@/components/strength/sparkline';
import { Button, Chip } from '@/components/ui';
import { STALE_DEPLOY_MESSAGE } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import { bodyMetricHref } from '@/lib/metrics-paths';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';
import type { ProgressData } from '../progress/load';
import type { ProgressPhotosData } from '../photos/load';
import { ProgressPhotosSection } from '../photos/progress-photos-section';
import { ProgressSection } from '../progress/progress-section';
import { CustomizeSheet } from './customize-sheet';
import type { MetricLayouts } from './load';
import { LogMetricDialog } from './log-metric-dialog';
import { RequiredMetricsSheet } from './required-sheet';
import { MetricsToast, RangeControl, useMetricRange } from './range-control';
import layout from '@/components/ui/layout.module.css';
import styles from './metrics.module.css';

type Client = { id: string; name: string; firstName: string };

/**
 * The Metrics tab: Body (a card per metric with its latest value, trend line and change over the range, each opening
 * the metric's page; Customize and + Log metric), then the InBody scan history right under it, then Strength (passed
 * in, drawn on the server). Which cards show and in what order is the coach's layout (Customize; resolveMetricLayout).
 */
export function MetricsView({
  workspaceId,
  client,
  units,
  entries,
  layouts,
  required,
  progress,
  photos,
  readOnly,
  openScan,
  strength,
}: {
  workspaceId: string;
  client: Client;
  units: Units;
  entries: MetricEntry<MetricTileKey>[];
  layouts: MetricLayouts;
  /** The metrics the coach requires for this client (Client's metrics). */
  required: readonly string[];
  progress: ProgressData;
  photos: ProgressPhotosData;
  readOnly: boolean;
  openScan: boolean;
  strength: ReactNode;
}) {
  const today = useLocalToday();
  const [range, setRange] = useMetricRange();
  const [logging, setLogging] = useState<MetricTileKey | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const [requiring, setRequiring] = useState(false);
  const [scanRequest, setScanRequest] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const customs: CustomMetricRecord[] = progress.customs;
  const { tiles } = resolveMetricLayout(layouts.defaultLayout, layouts.clientLayout, customs);
  const shown = shownMetricTiles(tiles).map((t) => t.def);
  // The Log metric chips: the cards shown, or all six built-in ones when every card is hidden. Apple Health readings
  // (steps, sleep, …) come only from the client's import, so they are never typed in here.
  const typed = (d: AnyMetricDefinition) => !isAppleHealthOnlyKey(d.key);
  const shownTyped = shown.filter(typed);
  const loggable = shownTyped.length > 0 ? shownTyped : tiles.filter((t) => !t.def.custom && typed(t.def)).map((t) => t.def);
  const firstKey = loggable[0]?.key ?? 'weight_kg';
  const summaries = shown.map((def) => ({ def, summary: metricSummary(entries, def.key, range, today) }));

  // ?sheet=log-metric (a refresh, or Overview's "+ Log metric") and ?sheet=customize-metrics open again (UI rules §8.3).
  useSheetOnLoad((id) => {
    if (readOnly) return false;
    if (id === 'customize-metrics') {
      setCustomizing(true);
      return true;
    }
    if (id === 'required-metrics') {
      setRequiring(true);
      return true;
    }
    if (id !== 'log-metric') return false;
    const pick = new URLSearchParams(window.location.search).get('metric');
    setLogging(isMetricTileKey(pick) && loggable.some((d) => d.key === pick) ? pick : firstKey);
    return true;
  });

  useEffect(() => {
    if (!toast || toast === STALE_DEPLOY_MESSAGE) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <>
      <section className={styles.section} aria-labelledby="body-metrics-heading" data-testid="body-metrics">
        <div className={styles.head}>
          <h2 id="body-metrics-heading" className={styles.heading}>Body</h2>
          <RangeControl range={range} onChange={setRange} />
          {readOnly ? null : (
            <span className={styles.headActions}>
              <Button variant="secondary" size="compact" onClick={() => setRequiring(true)} data-testid="required-metrics-open">
                Required metrics
              </Button>
              <Button variant="secondary" size="compact" onClick={() => setCustomizing(true)} phSafe>
                Customize
              </Button>
              <Button variant="big" size="compact" onClick={() => setLogging(firstKey)} phSafe>
                + Log metric
              </Button>
            </span>
          )}
        </div>
        {summaries.length === 0 ? (
          <p className={styles.empty}>No metrics are shown. Use Customize to choose some.</p>
        ) : null}
        <ul className={styles.cards} aria-label="Body metrics" hidden={summaries.length === 0}>
          {summaries.map(({ def, summary: s }) => (
            <li key={s.key}>
              <MetricCard
                def={def}
                summary={s}
                range={range}
                units={units}
                today={today}
                client={client}
                readOnly={readOnly || isAppleHealthOnlyKey(def.key)}
                onLog={() => setLogging(s.key)}
              />
            </li>
          ))}
        </ul>
      </section>

      <ProgressSection
        workspaceId={workspaceId}
        client={{ id: client.id, name: client.name, firstName: client.firstName }}
        units={units}
        data={progress}
        readOnly={readOnly}
        openScan={openScan}
        scanRequest={scanRequest}
      />

      <ProgressPhotosSection clientId={client.id} clientFirstName={client.firstName} data={photos} />

      {/* Same space above Strength as above InBody scans. */}
      <div className={styles.strength}>{strength}</div>

      {logging ? (
        <LogMetricDialog
          key={logging}
          clientId={client.id}
          clientFirstName={client.firstName}
          units={units}
          today={today}
          entries={entries}
          metrics={loggable}
          initialMetric={logging}
          onSaved={setToast}
          onClose={() => setLogging(null)}
          onAddScan={() => setScanRequest((n) => n + 1)}
        />
      ) : null}
      {customizing ? (
        <CustomizeSheet
          client={{ id: client.id, firstName: client.firstName }}
          units={units}
          layouts={layouts}
          customs={customs}
          onClose={() => setCustomizing(false)}
        />
      ) : null}
      {requiring ? (
        <RequiredMetricsSheet
          client={{ id: client.id, firstName: client.firstName }}
          units={units}
          customs={customs}
          required={required}
          onClose={() => setRequiring(false)}
        />
      ) : null}
      <MetricsToast text={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

function MetricCard({
  def,
  summary,
  range,
  units,
  today,
  client,
  readOnly,
  onLog,
}: {
  def: AnyMetricDefinition;
  summary: MetricSummary<MetricTileKey>;
  range: MetricRange;
  units: Units;
  today: string;
  client: Client;
  readOnly: boolean;
  onLog: () => void;
}) {
  const { key, latest, change, points } = summary;
  // "Maya only" on a metric the coach made for this client, "Added by Maya" on one the client made.
  const chip = metricScopeChip(def, 'coach', client.firstName);
  const label = chip ? (
    <span className={styles.nameRow}>
      <span className={styles.name}>{def.label}</span>
      <Chip tone={def.createdBy === 'client' ? 'info' : 'neutral'} phSafe={def.createdBy === 'client'} className={styles.inkChip}>
        {chip}
      </Chip>
    </span>
  ) : (
    <span className={styles.name}>{def.label}</span>
  );
  if (!latest) {
    const body = (
      <>
        {label}
        <span className={styles.notYet}>
          {isAppleHealthOnlyKey(key) ? 'Nothing from Apple Health or Health Connect yet' : 'Not logged yet'}
          {readOnly ? null : <> · <span className={styles.logHint}>+ Log</span></>}
        </span>
      </>
    );
    return readOnly ? (
      <div className={styles.card} data-metric={key}>{body}</div>
    ) : (
      <button type="button" className={styles.card} data-metric={key} onClick={onLog}>
        {body}
      </button>
    );
  }
  const parts = metricValueParts(def, latest.value, units);
  const meta = metricEntryMeta(latest, today, 'coach', client.firstName);
  const changeText = change !== null ? formatMetricDelta(def, change, units) : null;
  const over = METRIC_RANGE_LABELS[range] === 'All' ? 'all time' : METRIC_RANGE_LABELS[range];
  const href = `${bodyMetricHref(client.id, encodeURIComponent(key))}${range === '1y' ? '' : `?range=${range}`}`;
  return (
    // No aria-label: the visible text, in reading order, is the link's name ("Weight 68.4 kg −2.1 kg over 1 year Today ·
    // logged by Maya", "Biceps Maya only 13.4 in …"); the grid places the change top right.
    <Link href={href} className={styles.card} data-metric={key}>
      {label}
      <span className={styles.value}>
        <span className={styles.number}>{parts.value}</span>{' '}
        <span className={styles.unit}>{parts.unit}</span>
      </span>
      {changeText ? (
        <span className={styles.change}>
          {changeText}
          <span className={layout.srOnly}> over {over}</span>
        </span>
      ) : null}
      <Sparkline values={points.map((p) => metricToDisplay(def, p.value, units))} className={styles.spark} />
      <span className={styles.meta}>{meta}</span>
    </Link>
  );
}
