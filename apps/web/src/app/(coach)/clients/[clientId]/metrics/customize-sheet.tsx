'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  CUSTOM_METRIC_KINDS,
  CUSTOM_METRIC_KIND_LABELS,
  lengthUnitFor,
  metricLayoutOf,
  metricUnit,
  moveMetricTile,
  resolveMetricLayout,
  setMetricTileShown,
  type CustomMetricInput,
  type CustomMetricKind,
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
import pin from '@/app/(coach-shell)/home/home.module.css';
import {
  addCustomMetric,
  deleteCustomMetric,
  renameCustomMetric,
  resetMetricLayout,
  saveMetricLayout,
  type MetricLayoutInput,
  type Outcome,
} from './actions';
import type { MetricLayouts } from './load';
import styles from './metrics.module.css';

type Notice = { text: string; undo?: (() => void) | undefined };
/** What shows under the list: the new-metric form, or renaming / deleting one of the coach's own metrics. */
type Panel = { kind: 'add' } | { kind: 'rename' | 'delete'; tile: MetricTile } | null;

/**
 * "Customize metrics" (Body › Customize): which tiles the Metrics tab shows and in what order, and the coach's own
 * metrics. Like "Pinned forms on Home": a switch shows or hides a tile at once (no Save), a drag handle (or ↑/↓ on the
 * focused handle, or ⋯ Move up / Move down) reorders, and the footer confirms each change with Undo.
 * The layout is the coach's default for every client, unless "Use for <client> only" is on: then this client has a
 * layout of their own (switching it off, or "Reset to my default", goes back to the default). "+ New metric" adds a
 * metric of the coach's own (also on the InBody scan form), measured as a length, weight, percent or number, and shows
 * it last. ⋯ on one of his own metrics renames it or deletes it (archived: its history stays, its tile goes). Those
 * open in place under the list, never as a second pop-up; closing with something typed asks first.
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
  const [panel, setPanelState] = useState<Panel>(null);
  const [panelDirty, setPanelDirty] = useState(false);
  const setPanel = (p: Panel) => {
    setPanelState(p);
    setPanelDirty(false);
  };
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
      dirty={panelDirty}
      discardText={panel?.kind === 'rename' ? 'The new name isn’t saved yet.' : 'The metric you typed isn’t added yet.'}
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
        {forClient ? (
          <Button variant="quiet" size="compact" className={styles.newMetric} onClick={() => setOwnLayout(false)}>
            Reset to my default
          </Button>
        ) : null}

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
                  label={`More for ${t.def.label}`}
                  sheetOnPhone
                  items={[
                    { label: 'Move up', onSelect: () => moveBy(t.def.key, -1), unavailable: i === 0 },
                    { label: 'Move down', onSelect: () => moveBy(t.def.key, 1), unavailable: i === shownTiles.length - 1 },
                    ...(t.def.custom
                      ? [
                          { label: 'Rename…', onSelect: () => setPanel({ kind: 'rename', tile: t }) },
                          { label: 'Delete…', danger: true, onSelect: () => setPanel({ kind: 'delete', tile: t }) },
                        ]
                      : []),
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

        {panel?.kind === 'add' ? (
          <NewMetricForm
            units={units}
            onDirty={setPanelDirty}
            submit={(metric) => {
              // The layout as it stands when the form is sent (earlier changes are already in it), saved behind them.
              const layout = scopeInput(metricLayoutOf(tiles));
              return enqueue(() => addCustomMetric({ ...metric, layout }));
            }}
            onAdded={(label, key, layoutSaved) => {
              setPanel(null);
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
            onCancel={() => setPanel(null)}
          />
        ) : panel?.kind === 'rename' ? (
          <RenameMetricForm
            key={panel.tile.def.key}
            tile={panel.tile}
            onDirty={setPanelDirty}
            submit={(newName) => enqueue(() => renameCustomMetric(panel.tile.def.key.slice('custom:'.length), newName))}
            onDone={(newName) => {
              setPanel(null);
              setNotice({ text: `Renamed to ${newName}.` });
            }}
            onCancel={() => setPanel(null)}
          />
        ) : panel?.kind === 'delete' ? (
          <DeleteMetricConfirm
            key={panel.tile.def.key}
            tile={panel.tile}
            submit={() => enqueue(() => deleteCustomMetric(panel.tile.def.key.slice('custom:'.length)))}
            onDone={() => {
              setPanel(null);
              setNotice({ text: `${panel.tile.def.label} deleted. Its history is kept.` });
            }}
            onCancel={() => setPanel(null)}
          />
        ) : (
          <Button variant="secondary" onClick={() => setPanel({ kind: 'add' })} className={styles.newMetric}>
            + New metric
          </Button>
        )}
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}

/** Brings a panel under the list into view and puts the cursor in its first box (or on its first button). */
function usePanelFocus() {
  const ref = useRef<HTMLFormElement & HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  }, []);
  return ref;
}

/** Cancel, or "Discard changes?" first when something is typed. */
function CancelOrDiscard({ dirty, busy, onCancel }: { dirty: boolean; busy: boolean; onCancel: () => void }) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div className={styles.switch} role="group" aria-label="Discard changes?">
        <p>Discard changes?</p>
        <div className={styles.switchActions}>
          <Button variant="secondary" size="compact" onClick={() => setAsking(false)}>Keep editing</Button>
          <Button variant="danger" size="compact" onClick={onCancel}>Discard</Button>
        </div>
      </div>
    );
  }
  return (
    <Button variant="secondary" onClick={() => (dirty ? setAsking(true) : onCancel())} disabled={busy}>
      Cancel
    </Button>
  );
}

/** The unit a range is typed in: the coach's weight or length unit, %, or the number's own label. */
function rangeUnit(kind: CustomMetricKind, label: string, units: Units): string {
  if (kind === 'weight') return units;
  if (kind === 'length') return lengthUnitFor(units);
  if (kind === 'percent') return '%';
  return label.trim();
}

/**
 * A metric of the coach's own: name, what it is measured as (length or weight convert to each viewer's units; percent;
 * or a number with its own label), the allowed range in the coach's units, and decimals. It also joins the scan form.
 */
function NewMetricForm({
  units,
  submit,
  onAdded,
  onCancel,
  onDirty,
}: {
  units: Units;
  submit: (metric: CustomMetricInput) => ReturnType<typeof addCustomMetric>;
  onAdded: (label: string, key: string, layoutSaved: boolean) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const ref = usePanelFocus();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomMetricKind>('number');
  const [unit, setUnit] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [decimals, setDecimals] = useState('1');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = [name, unit, min, max].some((v) => v.trim() !== '');
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const shownUnit = rangeUnit(kind, unit, units);
  const withUnit = (label: string) => (shownUnit ? `${label} (${shownUnit})` : label);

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
      const outcome = await submit({ name, kind, unitLabel: unit, min: lo, max: hi, decimals: Number(decimals) });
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
      ref={ref}
      className={styles.newMetricForm}
      aria-label="New metric"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <TextField label="Metric name" {...notAContact('metric-title')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <SelectField
        label="Measured as"
        {...(kind === 'length' || kind === 'weight' ? { hint: 'Shown in each person’s own units, like weight and waist.' } : {})}
        value={kind}
        onChange={(e) => setKind(e.target.value as CustomMetricKind)}
      >
        {CUSTOM_METRIC_KINDS.map((k) => (
          <option key={k} value={k}>
            {k === 'number' ? 'Number + unit' : CUSTOM_METRIC_KIND_LABELS[k]}
          </option>
        ))}
      </SelectField>
      {kind === 'number' ? (
        <TextField label="Unit label" hint="For example reps, kcal or mmol/L. Optional." value={unit} maxLength={10} onChange={(e) => setUnit(e.target.value)} />
      ) : null}
      <div className={styles.pair}>
        <TextField label={withUnit('Smallest value')} inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
        <TextField label={withUnit('Largest value')} inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
      </div>
      <SelectField label="Decimals shown" value={decimals} onChange={(e) => setDecimals(e.target.value)}>
        <option value="0">None (12)</option>
        <option value="1">1 (12.5)</option>
        <option value="2">2 (12.25)</option>
      </SelectField>
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.switchActions}>
        <CancelOrDiscard dirty={dirty} busy={busy} onCancel={onCancel} />
        <Button type="submit" pending={busy}>
          {busy ? 'Adding…' : 'Add metric'}
        </Button>
      </div>
    </form>
  );
}

/** Rename one of the coach's own metrics (its values, unit and range stay). */
function RenameMetricForm({
  tile,
  submit,
  onDone,
  onCancel,
  onDirty,
}: {
  tile: MetricTile;
  submit: (name: string) => Promise<Outcome>;
  onDone: (name: string) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const ref = usePanelFocus();
  const [name, setName] = useState(tile.def.label);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== tile.def.label;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  async function rename() {
    if (!dirty) return onCancel();
    setBusy(true);
    setError(null);
    try {
      const outcome = await submit(name);
      if (outcome.ok) onDone(name.trim());
      else setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'measure_rename_failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={ref}
      className={styles.newMetricForm}
      aria-label={`Rename ${tile.def.label}`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void rename();
      }}
    >
      <TextField label="Metric name" labelSafe {...notAContact('metric-title')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.switchActions}>
        <CancelOrDiscard dirty={dirty} busy={busy} onCancel={onCancel} />
        <Button type="submit" pending={busy}>
          {busy ? 'Saving…' : 'Save name'}
        </Button>
      </div>
    </form>
  );
}

/** "Delete Hip?": the metric is archived, so its history stays but its tile and scan form field go. */
function DeleteMetricConfirm({
  tile,
  submit,
  onDone,
  onCancel,
}: {
  tile: MetricTile;
  submit: () => Promise<Outcome>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const ref = usePanelFocus();
  const textId = useId();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const outcome = await submit();
      if (outcome.ok) onDone();
      else setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'measure_archive_failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={ref} className={styles.newMetricForm} role="alertdialog" aria-label={`Delete ${tile.def.label}?`} aria-describedby={textId}>
      <p className={styles.deleteTitle}>Delete {tile.def.label}?</p>
      <p id={textId} className={styles.scopeSub}>
        Its tile disappears from every client’s Metrics tab, and from the scan form. The values logged so far are kept.
      </p>
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.switchActions}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={() => void confirm()} pending={busy}>
          {busy ? 'Deleting…' : 'Delete metric'}
        </Button>
      </div>
    </div>
  );
}

function DragIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 8h14M5 12h14M5 16h14" />
    </svg>
  );
}
