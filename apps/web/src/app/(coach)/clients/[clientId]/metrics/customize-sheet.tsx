'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  metricLayoutOf,
  metricUnit,
  moveMetricTile,
  resolveMetricLayout,
  setMetricTileShown,
  type CustomMetricInput,
  type CustomMetricRecord,
  type ErrorCode,
  type MetricLayout,
  type MetricTile,
  type Units,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SelectField, TextField, notAContact } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import formStyles from '@/components/forms/forms.module.css';
import pin from '../../../home/home.module.css';
import { addCustomMetric, resetMetricLayout, saveMetricLayout, type MetricLayoutInput, type Outcome } from './actions';
import type { MetricLayouts } from './load';
import styles from './metrics.module.css';

type Notice = { text: string; undo?: (() => void) | undefined };

/**
 * "Customize metrics" (Body › Customize): which tiles the Metrics tab shows and in what order, and the coach's own
 * metrics. Like "Pinned forms on Home": a switch shows or hides a tile at once (no Save), a drag handle (or ↑/↓ on the
 * focused handle, or ⋯ Move up / Move down) reorders, and the footer confirms each change with Undo.
 * The layout is the coach's default for every client, unless "Use for <client> only" is on: then this client has a
 * layout of their own (switching it off goes back to the default). "+ New metric" adds a metric of the coach's own
 * (also on the InBody scan form) and shows it last.
 */
export function CustomizeSheet({
  client,
  units,
  layouts,
  customs,
  onClose,
}: {
  client: { id: string; firstName: string };
  units: Units;
  layouts: MetricLayouts;
  customs: readonly CustomMetricRecord[];
  onClose: () => void;
}) {
  const hintId = useId();
  // Kept here so every change shows at once; each one is saved in order behind it.
  const [defaultLayout, setDefaultLayout] = useState<MetricLayout | null>(layouts.defaultLayout);
  const [clientLayout, setClientLayout] = useState<MetricLayout | null>(layouts.clientLayout);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(0);
  const [adding, setAdding] = useState(false);
  const [moved, setMoved] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<MetricTile[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const stopDrag = useRef<(() => void) | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => stopDrag.current?.(), []);

  const forClient = clientLayout !== null;
  const { tiles } = resolveMetricLayout(defaultLayout, clientLayout, customs);
  const shownTiles = dragOrder ?? tiles;
  const name = client.firstName.trim() || 'this client';

  /**
   * Runs a write after every earlier one (switches, moves, a new metric), so a quick second change never lands before
   * the first. Resolves with the write's own result.
   */
  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    setPending((n) => n + 1);
    const done = queue.current.then(run);
    queue.current = done.catch(() => undefined).finally(() => setPending((n) => n - 1));
    return done;
  }

  function save(run: () => Promise<Outcome>) {
    setError(null);
    enqueue(run)
      .then((outcome) => {
        if (!outcome.ok) setError(outcome.code);
      })
      .catch((e: unknown) => setError(failureCode(e, 'metric_layout_save_failed')));
  }

  const scopeInput = (layout: MetricLayout): MetricLayoutInput => ({
    clientId: forClient ? client.id : null,
    order: [...layout.order],
    hidden: [...layout.hidden],
  });

  /** Saves new tiles to the layout being edited, with Undo back to `before`. */
  function apply(next: MetricTile[], text: string, before: MetricTile[] = tiles) {
    const layout = metricLayoutOf(next);
    const previous = forClient ? clientLayout : defaultLayout;
    const set = forClient ? setClientLayout : setDefaultLayout;
    set(layout);
    save(() => saveMetricLayout(scopeInput(layout)));
    setNotice({
      text,
      undo: () => {
        const back = previous ?? metricLayoutOf(before);
        set(previous ?? back);
        save(() => saveMetricLayout(scopeInput(back)));
        setNotice({ text: 'Undone.' });
      },
    });
  }

  function setShown(tile: MetricTile, shown: boolean) {
    setMoved(null);
    apply(setMetricTileShown(tiles, tile.def.key, shown), `${tile.def.label} ${shown ? 'shown' : 'hidden'}.`);
  }

  function moveTo(key: string, to: number, from: MetricTile[] = tiles) {
    setMoved(key);
    const next = moveMetricTile(from, key, to);
    const label = next.find((t) => t.def.key === key)?.def.label ?? '';
    apply(next, `${label} moved to place ${next.findIndex((t) => t.def.key === key) + 1} of ${next.length}.`, from);
  }

  function setOwnLayout(on: boolean) {
    setMoved(null);
    if (on) {
      // Starts from what the coach sees now (the default), so nothing jumps.
      const layout = metricLayoutOf(tiles);
      setClientLayout(layout);
      save(() => saveMetricLayout({ clientId: client.id, order: layout.order, hidden: layout.hidden }));
      setNotice({ text: `${name} now has their own layout.` });
    } else {
      const previous = clientLayout;
      setClientLayout(null);
      save(() => resetMetricLayout(client.id));
      setNotice({
        text: `${name} uses your default layout again.`,
        undo: previous
          ? () => {
              setClientLayout(previous);
              save(() => saveMetricLayout({ clientId: client.id, order: [...previous.order], hidden: [...previous.hidden] }));
              setNotice({ text: 'Undone.' });
            }
          : undefined,
      });
    }
  }

  /** How many other rows have their middle above the pointer. */
  const placeAt = (y: number, key: string) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    return rows.filter((row) => row.dataset.key !== key && row.getBoundingClientRect().top + row.offsetHeight / 2 < y).length;
  };

  const onHandleDown = (key: string) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = tiles;
    let current = start;
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const next = moveMetricTile(current, key, placeAt(ev.clientY, key));
      if (next.map((t) => t.def.key).join() !== current.map((t) => t.def.key).join()) {
        current = next;
        setDragOrder(next);
      }
    };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      stopDrag.current = null;
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
      setDragging(null);
      setDragOrder(null);
      const to = current.findIndex((t) => t.def.key === key);
      if (to !== start.findIndex((t) => t.def.key === key)) moveTo(key, to, start);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    stopDrag.current?.();
    stopDrag.current = detach;
    setDragging(key);
    setDragOrder(start);
  };

  const moveBy = (key: string, by: -1 | 1) => {
    const at = tiles.findIndex((t) => t.def.key === key);
    const to = at + by;
    if (at < 0 || to < 0 || to >= tiles.length) return;
    moveTo(key, to);
  };
  const onHandleKey = (key: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    moveBy(key, e.key === 'ArrowUp' ? -1 : 1);
  };

  const unitText = (t: MetricTile) => {
    const unit = t.def.kind === 'percent' ? '%' : metricUnit(t.def, units);
    if (t.def.custom) return unit ? `Your metric · ${unit}` : 'Your metric';
    return unit;
  };

  const movedAt = moved ? tiles.findIndex((t) => t.def.key === moved) : -1;
  const movedTile = movedAt >= 0 ? tiles[movedAt] : undefined;

  return (
    <AdaptiveDialog
      historyId="customize-metrics"
      title="Customize metrics"
      titleSafe
      subtitle="Choose which metrics show on the Metrics tab, and their order."
      onClose={onClose}
      noKeyboardOnTouch
      footer={
        <p className={pin.pinStatus} role="status" aria-live="polite">
          {notice ? (
            <span className={pin.pinNotice}>
              <span>{notice.text}</span>
              {notice.undo ? (
                <button type="button" className={pin.pinUndo} onClick={notice.undo}>
                  Undo
                </button>
              ) : null}
            </span>
          ) : movedTile ? (
            `${movedTile.def.label}: place ${movedAt + 1} of ${tiles.length}`
          ) : (
            'Changes save straight away.'
          )}
        </p>
      }
    >
      <div className={pin.pinBody} data-pending={pending} data-testid="customize-metrics-body">
        <p id={hintId} className={pin.srOnly}>
          Drag to reorder, or press the up and down arrow keys.
        </p>

        <div className={pin.pinRow} data-testid="customize-scope">
          <span className={pin.dragSpace} aria-hidden="true" />
          <span className={pin.who}>
            <span id="metrics-scope" className={pin.pinName}>
              Use for {name} only
            </span>
            <span className={styles.scopeSub} data-ph-safe="">
              {forClient ? `Changes here apply to ${name} only.` : 'Changes here apply to every client without their own layout.'}
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={forClient}
            aria-labelledby="metrics-scope"
            className={formStyles.switch}
            onClick={() => setOwnLayout(!forClient)}
          >
            <span className={formStyles.srOnly}>{forClient ? 'On' : 'Off'}</span>
          </button>
        </div>

        <section aria-labelledby="metric-tiles-group" className={pin.pinGroup}>
          <h3 id="metric-tiles-group" className={pin.pinGroupTitle}>
            {forClient ? `${name}’s metrics` : 'Metrics for every client'}
          </h3>
          <ul ref={listRef} className={pin.pinList} aria-label="Metrics">
            {shownTiles.map((t, i) => (
              <li
                key={t.def.key}
                data-key={t.def.key}
                className={cx(pin.pinRow, dragging === t.def.key && pin.pinRowLifted, !t.shown && pin.pinRowOff)}
                data-testid="customize-metric-row"
                data-shown={t.shown}
              >
                <button
                  type="button"
                  className={pin.dragHandle}
                  aria-label={`Reorder ${t.def.label}`}
                  aria-describedby={hintId}
                  onPointerDown={onHandleDown(t.def.key)}
                  onKeyDown={onHandleKey(t.def.key)}
                >
                  <DragIcon />
                </button>
                <span className={pin.who}>
                  <span id={`metric-${t.def.key}`} className={pin.pinName} data-ph-safe={t.def.custom ? undefined : ''}>
                    {t.def.label}
                  </span>
                  {unitText(t) ? <span className={pin.sub}>{unitText(t)}</span> : null}
                </span>
                <MoreMenu
                  label={`Move ${t.def.label}`}
                  sheetOnPhone
                  items={[
                    { label: 'Move up', onSelect: () => moveBy(t.def.key, -1), unavailable: i === 0 },
                    { label: 'Move down', onSelect: () => moveBy(t.def.key, 1), unavailable: i === shownTiles.length - 1 },
                  ]}
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={t.shown}
                  aria-labelledby={`metric-${t.def.key}`}
                  className={formStyles.switch}
                  onClick={() => setShown(t, !t.shown)}
                >
                  <span className={formStyles.srOnly}>{t.shown ? 'Shown' : 'Hidden'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {adding ? (
          <NewMetricForm
            submit={(metric) => {
              // The layout as it stands when the form is sent (earlier changes are already in it), saved behind them.
              const layout = scopeInput(metricLayoutOf(tiles));
              return enqueue(() => addCustomMetric({ ...metric, layout }));
            }}
            onAdded={(label, key, layoutSaved) => {
              setAdding(false);
              setMoved(null);
              if (layoutSaved) {
                const layout = metricLayoutOf(tiles);
                const next = { order: [...layout.order.filter((k) => k !== key), key], hidden: layout.hidden.filter((k) => k !== key) };
                (forClient ? setClientLayout : setDefaultLayout)(next);
                setNotice({ text: `${label} added.` });
              } else {
                // Made, but not switched on: it is in the list (hidden) once the page refreshes.
                setNotice({ text: `${label} added. Switch it on in the list to show it.` });
              }
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <Button variant="secondary" onClick={() => setAdding(true)} className={styles.newMetric}>
            + New metric
          </Button>
        )}
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}

/** A metric of the coach's own: name, unit label, allowed range and decimals. It also joins the InBody scan form. */
function NewMetricForm({
  submit,
  onAdded,
  onCancel,
}: {
  submit: (metric: CustomMetricInput) => ReturnType<typeof addCustomMetric>;
  onAdded: (label: string, key: string, layoutSaved: boolean) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [decimals, setDecimals] = useState('1');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    const lo = Number(min.trim().replace(',', '.'));
    const hi = Number(max.trim().replace(',', '.'));
    if (min.trim() === '' || max.trim() === '' || !Number.isFinite(lo) || !Number.isFinite(hi)) {
      setError('measure_range_not_numbers');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await submit({ name, unitLabel: unit, min: lo, max: hi, decimals: Number(decimals) });
      if (outcome.ok) onAdded(name.trim(), outcome.key, outcome.layoutSaved);
      else setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'measure_add_offline'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.newMetricForm}
      aria-label="New metric"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <TextField label="Metric name" {...notAContact('metric-title')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <TextField label="Unit label" hint="For example cm, reps or kcal. Optional." value={unit} maxLength={10} onChange={(e) => setUnit(e.target.value)} />
      <div className={styles.pair}>
        <TextField label="Smallest value" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
        <TextField label="Largest value" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
      </div>
      <SelectField label="Decimals shown" value={decimals} onChange={(e) => setDecimals(e.target.value)}>
        <option value="0">None (12)</option>
        <option value="1">1 (12.5)</option>
        <option value="2">2 (12.25)</option>
      </SelectField>
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.switchActions}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" pending={busy}>
          {busy ? 'Adding…' : 'Add metric'}
        </Button>
      </div>
    </form>
  );
}

function DragIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 8h14M5 12h14M5 16h14" />
    </svg>
  );
}
