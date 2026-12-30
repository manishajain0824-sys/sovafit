'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  METRIC_RANGE_LABELS,
  addDays,
  canDeleteMetricEntry,
  canEditMetricEntry,
  formatMetricDelta,
  formatMetricValue,
  formatShortDate,
  isAppleHealthOnlyKey,
  metricChartView,
  metricEntryMeta,
  metricSummary,
  metricToDisplay,
  metricUnit,
  type ErrorCode,
  type AnyMetricDefinition,
  type MetricEntry,
  type MetricTileKey,
  type Units,
} from '@caltracker/shared';
import { MetricChart } from '@/components/charts/metric-chart';
import { MoreMenu } from '@/components/more-menu';
import { AdaptiveDialog, Button, ButtonLink, ErrorText, ListRow, PageHeader, RowList, type AdaptiveDialogHandle } from '@/components/ui';
import { STALE_DEPLOY_MESSAGE, failureCode } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';
import { deleteMetricEntry } from '../../actions';
import { LogMetricDialog, metricWord } from '../../log-metric-dialog';
import { MetricsToast, RangeControl, useMetricRange } from '../../range-control';
import styles from '../../metrics.module.css';

const RANGE_DAYS = { '3m': 91, '1y': 365, all: null } as const;

type Entry = MetricEntry<MetricTileKey>;
type Editing = { entry: Entry | null };

/**
 * A metric's page: latest value and change, chart, entries. The coach edits any typed-in value (theirs or the
 * client's) and deletes any Metrics value, an Apple Health one too (Delete only: a re-sync would undo an edit); scan
 * values open their printout instead. A removed client's page is read-only.
 */
export function MetricDetail({
  back,
  client,
  metric: def,
  units,
  entries,
  printouts,
  readOnly,
}: {
  back: ReactNode;
  client: { id: string; firstName: string };
  /** A built-in metric or a custom one (the coach's or the client's). */
  metric: AnyMetricDefinition;
  units: Units;
  entries: Entry[];
  /** Signed printout links by scan id. */
  printouts: Record<string, string>;
  readOnly: boolean;
}) {
  const today = useLocalToday();
  const [range, setRange] = useMetricRange();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const metricKey = def.key;
  const word = metricWord(def);
  const summary = metricSummary(entries, metricKey, range, today);
  const days = RANGE_DAYS[range];
  const from = days === null ? null : addDays(today, -days);
  const shown = entries
    .filter((e) => from === null || e.measuredOn >= from)
    .sort((a, b) => (a.measuredOn !== b.measuredOn ? (a.measuredOn < b.measuredOn ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
  const editable = (e: Entry) => !readOnly && canEditMetricEntry(e, 'coach');
  const deletable = (e: Entry) => !readOnly && canDeleteMetricEntry(e, 'coach');
  // Steps, sleep and the other Apple Health readings come only from the client's import: nothing to log by hand.
  const loggable = !readOnly && !isAppleHealthOnlyKey(metricKey);

  useSheetOnLoad((id) => {
    if (readOnly) return false;
    if (id === 'log-metric') {
      if (!loggable) return false;
      setEditing({ entry: null });
      return true;
    }
    const entry = id.startsWith('edit-metric-') ? entries.find((e) => `edit-metric-${e.id}` === id && editable(e)) : undefined;
    if (!entry) return false;
    setEditing({ entry });
    return true;
  });

  useEffect(() => {
    if (!toast || toast === STALE_DEPLOY_MESSAGE) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const latest = summary.latest;
  const unit = metricUnit(def, units);
  const chart = metricChartView({
    readings: entries.map((e) => ({ date: e.measuredOn, value: e.value, note: metricEntryMeta(e, today, 'coach', client.firstName) })),
    range,
    days: RANGE_DAYS[range],
    today,
    format: (v) => formatMetricValue(def, v, units),
  });
  // Grid labels: "150 lb", "21%", "8k steps".
  const axisText = (v: number) => {
    const n = Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v);
    return def.kind === 'percent' ? `${n}%` : unit ? `${n} ${unit}` : n;
  };
  const first = chart.dots[0];
  const last = chart.dots.at(-1);
  const chartSummary =
    first && last && chart.dots.length > 1
      ? `${def.label} went from ${first.valueText} on ${formatShortDate(first.date, today)} to ${last.valueText} on ${formatShortDate(last.date, today)}.`
      : `${def.label}: ${chart.dots.length} value in this range.`;
  const over = range === 'all' ? 'all time' : METRIC_RANGE_LABELS[range];

  return (
    <div className={styles.page}>
      {back}
      <PageHeader
        title={def.longLabel}
        action={
          !loggable ? undefined : (
            <Button variant="create" size="compact" onClick={() => setEditing({ entry: null })} aria-label={`Log ${word}`}>
              + Log
            </Button>
          )
        }
      />

      <section className={styles.latest} aria-label="Latest" data-testid="metric-latest">
        <span className={styles.name}>Latest</span>
        {latest ? (
          <>
            <span className={styles.latestRow}>
              <span className={styles.number}>{formatMetricValue(def, latest.value, units)}</span>
              {summary.change !== null ? <span className={styles.change}>{formatMetricDelta(def, summary.change, units)} over {over}</span> : null}
            </span>
            <span className={styles.meta}>{metricEntryMeta(latest, today, 'coach', client.firstName)}</span>
          </>
        ) : (
          <span className={styles.meta}>Not logged yet</span>
        )}
      </section>

      <nav aria-label="Range" className={styles.rangeNav}>
        <RangeControl range={range} onChange={setRange} />
      </nav>

      {chart.dots.length === 0 ? (
        <p className={styles.empty}>
          {entries.length === 0 ? `No ${word} logged yet.` : 'No entries in this range.'}{' '}
          {entries.length > 0 && range !== 'all' ? (
            <button type="button" className={styles.linkButton} onClick={() => setRange('all')}>Show all</button>
          ) : null}
        </p>
      ) : (
        <div className={`card-l1 card-accent ${styles.chartCard}`} data-testid="metric-chart-card">
          <MetricChart
            key={range}
            view={chart}
            title={`${def.label}, ${over}`}
            toShown={(v) => metricToDisplay(def, v, units)}
            axisText={axisText}
            summary={chartSummary}
            minStep={1 / 10 ** def.decimals}
          />
        </div>
      )}

      {shown.length > 0 ? (
        <section className={styles.entries} aria-labelledby="metric-entries-heading">
          <h2 id="metric-entries-heading" className={styles.entriesHeading}>Entries</h2>
          <RowList aria-labelledby="metric-entries-heading" data-testid="metric-entries">
            {shown.map((e) => {
              const when = formatShortDate(e.measuredOn, today);
              const value = formatMetricValue(def, e.value, units);
              const printout = e.source === 'inbody_scan' ? printouts[e.id] : undefined;
              return (
                <ListRow
                  key={`${e.origin}-${e.id}`}
                  title={value}
                  meta={metricEntryMeta(e, today, 'coach', client.firstName)}
                  itemProps={{ 'data-entry': `${when} ${value}` }}
                  action={
                    printout ? (
                      <ButtonLink variant="quiet" size="compact" href={printout} target="_blank" rel="noopener noreferrer" aria-label={`View printout of the ${when} scan`}>
                        View printout
                      </ButtonLink>
                    ) : undefined
                  }
                  more={
                    editable(e) || deletable(e) ? (
                      <MoreMenu
                        label={`More for ${value} on ${when}`}
                        items={[
                          ...(editable(e) ? [{ label: 'Edit entry', onSelect: () => setEditing({ entry: e }) }] : []),
                          ...(deletable(e) ? [{ label: 'Delete entry…', danger: true, onSelect: () => setDeleting(e) }] : []),
                        ]}
                      />
                    ) : undefined
                  }
                />
              );
            })}
          </RowList>
        </section>
      ) : null}

      {editing ? (
        <LogMetricDialog
          key={editing.entry?.id ?? 'new'}
          clientId={client.id}
          clientFirstName={client.firstName}
          units={units}
          today={today}
          entries={entries}
          metrics={[def]}
          initialMetric={metricKey}
          entry={editing.entry ?? undefined}
          onSaved={setToast}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {deleting ? (
        <DeleteEntryDialog
          entry={deleting}
          text={`${formatMetricValue(def, deleting.value, units)} on ${formatShortDate(deleting.measuredOn, today)}`}
          word={word}
          safe={!def.custom}
          onDeleted={() => setToast('Entry deleted.')}
          onClose={() => setDeleting(null)}
        />
      ) : null}
      <MetricsToast text={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function DeleteEntryDialog({ entry, text, word, safe, onDeleted, onClose }: { entry: Entry; text: string; word: string; safe: boolean; onDeleted: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  async function confirm() {
    setPending(true);
    setError(null);
    try {
      const outcome = await deleteMetricEntry(entry.id);
      if (outcome.ok || outcome.code === 'metric_already_gone') {
        await ref.current?.close();
        onDeleted();
        return;
      }
      setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'metric_delete_failed'));
    } finally {
      setPending(false);
    }
  }
  return (
    <AdaptiveDialog
      ref={ref}
      historyId={`delete-metric-${entry.id}`}
      role="alertdialog"
      describedBy={bodyId}
      title={`Delete this ${word} entry?`}
      titleSafe={safe}
      busy={pending}
      stackFooterOnPhone
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Cancel</Button>
          <Button variant="danger" onClick={() => void confirm()} pending={pending} phSafe>{pending ? 'Deleting…' : 'Delete entry'}</Button>
        </>
      }
    >
      <p id={bodyId} className={styles.empty}>{text} will be deleted. This can’t be undone.</p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}
