'use client';

import { useEffect, useLayoutEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  CUSTOM_METRIC_KINDS,
  CUSTOM_METRIC_KIND_LABELS,
  canShowForAllClients,
  lengthUnitFor,
  metricLayoutOf,
  metricLayoutShowingForAll,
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
  showCustomMetricForAll,
  type MetricLayoutInput,
  type MetricScope,
  type Outcome,
} from './actions';
import type { MetricLayouts } from './load';
import { MetricScopeChoice } from './scope-choice';
import styles from './metrics.module.css';

type Notice = { text: string; action?: { label: string; run: () => void } | undefined };
/** What shows under the list: the new-metric form, or renaming, deleting or showing for all one of the custom metrics. */
type Panel = { kind: 'add' } | { kind: 'rename' | 'delete' | 'widen'; tile: MetricTile } | null;
type Group = 'every' | 'only';

const groupOf = (t: MetricTile): Group => (t.def.clientId ? 'only' : 'every');
const customId = (key: string) => key.slice('custom:'.length);

/**
 * "Customize metrics" (Body › Customize): which tiles the Metrics tab shows and in what order, and the custom metrics.
 * Like "Pinned forms on Home": a switch shows or hides a tile at once (no Save), a drag handle (or ↑/↓ on the focused
 * handle, or ⋯ Move up / Move down) reorders within its group, and the footer confirms each change with Undo.
 * The layout is the coach's default for every client, unless "Custom layout for <Name>" is on: then this client has a
 * layout of their own (switching it off, or "Reset to my default", goes back to the default).
 * Two groups: "Metrics for every client" (built-in and all-client metrics) and "Only for <Name>" (this client's own
 * metrics, made by the coach or by the client). The default layout is for every client, so while it is edited the
 * second group is not part of it: its rows have ⋯ (Show for all clients…, Rename…, Delete…) but no switch or moves,
 * and they never go into the saved default.
 * "+ New metric" adds one for this client only or for all clients (the form always starts on This client only: the
 * smaller blast radius, spec "Decided"); while it is open its Cancel / Add metric are pinned in the footer. ⋯ renames or deletes a custom metric (archived: its history stays, its tile
 * goes), and on one the coach made for this client offers "Show for all clients…". Those open in place under the list,
 * never as a second pop-up; closing with something typed asks first.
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
  /** This client's custom metrics and the all-client ones. */
  customs: readonly CustomMetricRecord[];
  onClose: () => void;
}) {
  const hintId = useId();
  const lockId = useId();
  const addFormId = useId();
  const [adding, setAdding] = useState(false);
  // Delete / Show for all clients is saving: the sheet stays open until it is done.
  const [confirming, setConfirming] = useState(false);
  const [addNamed, setAddNamed] = useState(false);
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
    setAdding(false);
    setConfirming(false);
    setAddNamed(false);
  };
  // Shown for all clients here, before the page's data catches up.
  const [widened, setWidened] = useState<ReadonlySet<string>>(new Set());
  // Added for all clients, but not yet put on the layouts (that step failed): "Show for all clients…" tries again.
  const [notShown, setNotShown] = useState<ReadonlySet<string>>(new Set());
  // A write that puts a metric on the layouts is running (an all-client add, Show for all clients): until it is done
  // and mirrored here, switches and moves wait, so a layout saved meanwhile can't leave the new metric out.
  const [locking, setLocking] = useState(0);
  const locked = locking > 0;
  // A control tapped while on hold says why (ui-rules 4.2: aria-disabled, still focusable, with a reason).
  const [lockSaid, setLockSaid] = useState(false);
  const sayLocked = () => setLockSaid(true);
  const onHold = locked ? ({ 'aria-disabled': true, 'aria-describedby': lockId } as const) : {};
  const [moved, setMoved] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<MetricTile[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const listRefs = useRef<Record<Group, HTMLUListElement | null>>({ every: null, only: null });
  const stopDrag = useRef<(() => void) | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => stopDrag.current?.(), []);

  const forClient = clientLayout !== null;
  const name = client.firstName.trim() || 'this client';
  const records = customs.map((c) => (widened.has(c.id) ? { ...c, client_id: null } : c));
  const recordOf = (t: MetricTile) => (t.def.custom ? records.find((c) => c.id === customId(t.def.key)) : undefined);
  const resolved = resolveMetricLayout(defaultLayout, clientLayout, forClient ? records : records.filter((c) => !c.client_id)).tiles;
  // One list, the every-client group first: moves stay inside a group.
  const tiles = [...resolved.filter((t) => groupOf(t) === 'every'), ...resolved.filter((t) => groupOf(t) === 'only')];
  const shownTiles = dragOrder ?? tiles;
  // While the default is edited: this client's own metrics, listed apart (never part of `tiles`, so never saved into it).
  const ownRows = forClient
    ? []
    : resolveMetricLayout(null, null, records.filter((c) => c.client_id)).tiles.filter((t) => t.def.custom);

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
      action: {
        label: 'Undo',
        run: () => {
          const back = previous ?? metricLayoutOf(before);
          set(previous ?? back);
          save(() => saveMetricLayout(scopeInput(back)));
          setNotice({ text: 'Undone.' });
        },
      },
    });
  }

  /** Where a tile sits in its group: "place 2 of 3". */
  const placeOf = (list: readonly MetricTile[], key: string) => {
    const tile = list.find((t) => t.def.key === key);
    const inGroup = tile ? list.filter((t) => groupOf(t) === groupOf(tile)) : [];
    return { at: inGroup.findIndex((t) => t.def.key === key), of: inGroup.length, tile };
  };

  function setShown(tile: MetricTile, shown: boolean) {
    if (locked) return sayLocked();
    setMoved(null);
    apply(setMetricTileShown(tiles, tile.def.key, shown), `${tile.def.label} ${shown ? 'shown' : 'hidden'}.`);
  }

  function moveTo(key: string, to: number, from: MetricTile[] = tiles) {
    if (locked) return sayLocked();
    setMoved(key);
    const next = moveMetricTile(from, key, to);
    const { at, of, tile } = placeOf(next, key);
    apply(next, `${tile?.def.label ?? ''} moved to place ${at + 1} of ${of}.`, from);
  }

  function setOwnLayout(on: boolean) {
    if (locked) return sayLocked();
    setMoved(null);
    if (on) {
      // Starts from what the coach sees now (the default), so nothing jumps.
      const layout = metricLayoutOf(tiles);
      setClientLayout(layout);
      save(() => saveMetricLayout({ clientId: client.id, order: layout.order, hidden: layout.hidden }));
      setNotice({ text: `Custom layout for ${name} is on.` });
    } else {
      const previous = clientLayout;
      setClientLayout(null);
      save(() => resetMetricLayout(client.id));
      setNotice({
        text: `${name} uses your default layout again.`,
        action: previous
          ? {
              label: 'Undo',
              run: () => {
                setClientLayout(previous);
                save(() => saveMetricLayout({ clientId: client.id, order: [...previous.order], hidden: [...previous.hidden] }));
                setNotice({ text: 'Undone.' });
              },
            }
          : undefined,
      });
    }
  }

  /** Runs a write that changes the layouts with switches and moves on hold, and mirrors its result before letting go. */
  async function whileLocked<T>(run: () => Promise<T>, mirror: (result: T) => void): Promise<T> {
    setLocking((n) => n + 1);
    try {
      const result = await enqueue(run);
      mirror(result);
      return result;
    } finally {
      setLocking((n) => n - 1);
      setLockSaid(false);
    }
  }

  /** A metric now shows for all clients: the layouts here match what the database wrote. */
  function markShownForAll(id: string, wasOneClient: boolean) {
    const key = `custom:${id}`;
    setWidened((s) => new Set(s).add(id));
    setNotShown((s) => new Set([...s].filter((x) => x !== id)));
    setDefaultLayout((l) => metricLayoutShowingForAll(l, key, wasOneClient, 'default'));
    setClientLayout((l) => metricLayoutShowingForAll(l, key, wasOneClient, 'client'));
  }

  const showForAll = (id: string, wasOneClient: boolean) =>
    whileLocked(
      () => showCustomMetricForAll(id),
      (outcome) => {
        if (outcome.ok) markShownForAll(id, wasOneClient);
      },
    );

  /** Puts a metric just added for all clients on the layouts again, after that step failed. */
  function retryShowForAll(id: string, label: string) {
    setError(null);
    showForAll(id, false)
      .then((outcome) => (outcome.ok ? setNotice({ text: `${label} shows for all clients.` }) : setError(outcome.code)))
      .catch((e: unknown) => setError(failureCode(e, 'metric_widen_failed')));
  }

  /** How many other rows of the group have their middle above the pointer. */
  const placeAt = (y: number, key: string, group: Group) => {
    const rows = [...(listRefs.current[group]?.children ?? [])] as HTMLElement[];
    return rows.filter((row) => row.dataset.key !== key && row.getBoundingClientRect().top + row.offsetHeight / 2 < y).length;
  };

  const onHandleDown = (key: string, group: Group) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    if (locked) return sayLocked();
    e.preventDefault();
    const start = tiles;
    const offset = group === 'every' ? 0 : start.filter((t) => groupOf(t) === 'every').length;
    let current = start;
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const next = moveMetricTile(current, key, offset + placeAt(ev.clientY, key, group));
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
    const [from, onto] = [tiles[at], tiles[to]];
    if (!from || !onto || groupOf(from) !== groupOf(onto)) return;
    moveTo(key, to);
  };
  const onHandleKey = (key: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    moveBy(key, e.key === 'ArrowUp' ? -1 : 1);
  };

  const unitText = (t: MetricTile) => {
    const unit = t.def.kind === 'percent' ? '%' : metricUnit(t.def, units);
    if (t.def.custom && t.def.createdBy === 'client') return unit ? `${unit} · added by ${name}` : `Added by ${name}`;
    return unit;
  };

  const movedPlace = moved ? placeOf(tiles, moved) : null;
  const groups: { id: Group; title: string; tiles: MetricTile[]; fixed: boolean }[] = [
    { id: 'every' as const, title: 'Metrics for every client', tiles: shownTiles.filter((t) => groupOf(t) === 'every'), fixed: false },
    forClient
      ? { id: 'only' as const, title: `Only for ${name}`, tiles: shownTiles.filter((t) => groupOf(t) === 'only'), fixed: false }
      : { id: 'only' as const, title: `Only for ${name}`, tiles: ownRows, fixed: true },
  ].filter((g) => g.tiles.length > 0);
  const sheetTitle = (t: MetricTile) =>
    t.def.createdBy === 'client' ? `${t.def.label} · added by ${name}` : t.def.clientId ? `${t.def.label} · only for ${name}` : t.def.label;

  return (
    <AdaptiveDialog
      historyId="customize-metrics"
      title="Customize metrics"
      titleSafe
      subtitle="Choose which metrics show on the Metrics tab, and their order."
      onClose={onClose}
      dirty={panelDirty}
      busy={adding || confirming}
      discardText={panel?.kind === 'rename' ? 'The new name isn’t saved yet.' : 'The metric you typed isn’t added yet.'}
      noKeyboardOnTouch
      footer={
        panel?.kind === 'add' ? (
          // The new metric's buttons stay in reach while its fields scroll (ui-rules §5.2: footer pinned).
          <>
            <CancelOrDiscard dirty={panelDirty} busy={adding} onCancel={() => setPanel(null)} />
            <Button type="submit" form={addFormId} pending={adding} disabled={!addNamed} disabledReason="Type a name for the metric first.">
              {adding ? 'Adding…' : 'Add metric'}
            </Button>
          </>
        ) : (
        <p className={pin.pinStatus} role="status" aria-live="polite">
          {notice ? (
            <span className={pin.pinNotice}>
              <span>{notice.text}</span>
              {notice.action ? (
                <button
                  type="button"
                  className={cx(pin.pinUndo, styles.onHold)}
                  {...onHold}
                  onClick={() => (locked ? sayLocked() : notice.action?.run())}
                >
                  {notice.action.label}
                </button>
              ) : null}
            </span>
          ) : movedPlace?.tile ? (
            `${movedPlace.tile.def.label}: place ${movedPlace.at + 1} of ${movedPlace.of}`
          ) : (
            'Changes save straight away.'
          )}
        </p>
        )
      }
    >
      <div className={pin.pinBody} data-pending={pending} data-locked={locked} data-testid="customize-metrics-body">
        <p id={hintId} className={pin.srOnly}>
          Drag to reorder, or press the up and down arrow keys.
        </p>
        <p id={lockId} className={pin.srOnly}>
          {locked ? 'Saving… one moment.' : ''}
        </p>
        <p className={pin.srOnly} role="status" aria-live="polite">
          {locked && lockSaid ? 'Saving… one moment.' : ''}
        </p>

        <div className={pin.pinRow} data-testid="customize-scope">
          <span className={pin.dragSpace} aria-hidden="true" />
          <span className={pin.who}>
            <span id="metrics-scope" className={pin.pinName}>
              Custom layout for {name}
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
            className={cx(formStyles.switch, styles.onHold)}
            {...onHold}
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

        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`metric-group-${g.id}`} className={pin.pinGroup}>
            <h3 id={`metric-group-${g.id}`} className={pin.pinGroupTitle} data-ph-safe={g.id === 'every' ? '' : undefined}>
              {g.title}
            </h3>
            {g.fixed ? <p className={styles.groupNote}>To hide or reorder, turn on Custom layout for {name}.</p> : null}
            <ul
              ref={(el) => {
                listRefs.current[g.id] = el;
              }}
              className={pin.pinList}
              aria-labelledby={`metric-group-${g.id}`}
            >
              {g.tiles.map((t, i) => {
                const record = recordOf(t);
                const canWiden = !!record && (canShowForAllClients(record) || notShown.has(record.id));
                return (
                  <li
                    key={t.def.key}
                    data-key={t.def.key}
                    className={cx(pin.pinRow, dragging === t.def.key && pin.pinRowLifted, !t.shown && pin.pinRowOff)}
                    data-testid="customize-metric-row"
                    data-shown={t.shown}
                  >
                    {g.fixed ? (
                      <span className={styles.handleSpace} aria-hidden="true" />
                    ) : (
                      <button
                        type="button"
                        aria-label={`Reorder ${t.def.label}`}
                        className={cx(pin.dragHandle, styles.onHold)}
                        data-no-sheet-pull=""
                        {...onHold}
                        aria-describedby={locked ? `${hintId} ${lockId}` : hintId}
                        onPointerDown={onHandleDown(t.def.key, g.id)}
                        onKeyDown={onHandleKey(t.def.key)}
                      >
                        <DragIcon />
                      </button>
                    )}
                    <span className={pin.who}>
                      <span id={`metric-${t.def.key}`} className={pin.pinName} data-ph-safe={t.def.custom ? undefined : ''}>
                        {t.def.label}
                      </span>
                      {unitText(t) ? <span className={pin.sub}>{unitText(t)}</span> : null}
                    </span>
                    <MoreMenu
                      label={`More for ${t.def.label}`}
                      sheetOnPhone
                      title={sheetTitle(t)}
                      items={[
                        ...(g.fixed
                          ? []
                          : [
                              { label: 'Move up', onSelect: () => moveBy(t.def.key, -1), unavailable: locked || i === 0 },
                              { label: 'Move down', onSelect: () => moveBy(t.def.key, 1), unavailable: locked || i === g.tiles.length - 1 },
                            ]),
                        ...(canWiden ? [{ label: 'Show for all clients…', onSelect: () => setPanel({ kind: 'widen', tile: t }) }] : []),
                        ...(t.def.custom
                          ? [
                              { label: 'Rename…', onSelect: () => setPanel({ kind: 'rename', tile: t }) },
                              { label: 'Delete…', danger: true, onSelect: () => setPanel({ kind: 'delete', tile: t }) },
                            ]
                          : []),
                      ]}
                    />
                    {g.fixed ? null : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={t.shown}
                        aria-labelledby={`metric-${t.def.key}`}
                        className={cx(formStyles.switch, styles.onHold)}
                        {...onHold}
                        onClick={() => setShown(t, !t.shown)}
                      >
                        <span className={formStyles.srOnly}>{t.shown ? 'Shown' : 'Hidden'}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {panel?.kind === 'add' ? (
          <NewMetricForm
            id={addFormId}
            units={units}
            clientFirstName={client.firstName}
            onDirty={setPanelDirty}
            onBusy={setAdding}
            onNamed={setAddNamed}
            submit={(metric, scope) => {
              const add = () => addCustomMetric({ ...metric, clientId: client.id, scope });
              // A one-client metric shows on this client's Metrics by itself: no layout to change.
              if (scope === 'client') return enqueue(add);
              return whileLocked(add, (added) => {
                if (!added.ok) return;
                if (added.shownForAll) {
                  setDefaultLayout((l) => metricLayoutShowingForAll(l, added.key, false, 'default'));
                  setClientLayout((l) => metricLayoutShowingForAll(l, added.key, false, 'client'));
                } else {
                  setNotShown((s) => new Set(s).add(customId(added.key)));
                }
              });
            }}
            onAdded={(label, scope, added) => {
              setPanel(null);
              setMoved(null);
              if (scope === 'client') {
                setNotice({ text: `${label} added for ${name} only.` });
              } else if (added.shownForAll) {
                setNotice({ text: `${label} added.` });
              } else {
                const id = customId(added.key);
                setNotice({ text: `${label} added. Could not show it for all clients.`, action: { label: 'Try again', run: () => retryShowForAll(id, label) } });
              }
            }}
          />
        ) : panel?.kind === 'rename' ? (
          <RenameMetricForm
            key={panel.tile.def.key}
            tile={panel.tile}
            onDirty={setPanelDirty}
            onBusy={setConfirming}
            submit={(newName) => enqueue(() => renameCustomMetric(customId(panel.tile.def.key), newName))}
            onDone={(newName) => {
              setPanel(null);
              setNotice({ text: `Renamed to ${newName}.` });
            }}
            onCancel={() => setPanel(null)}
          />
        ) : panel?.kind === 'delete' ? (
          <ConfirmPanel
            key={panel.tile.def.key}
            title={`Delete ${panel.tile.def.label}?`}
            text={`Its tile disappears from ${panel.tile.def.clientId ? `${name}’s` : 'every client’s'} Metrics tab, and from the scan form. The values logged so far are kept.`}
            confirm="Delete metric"
            busyText="Deleting…"
            danger
            fallback="measure_archive_failed"
            submit={() => enqueue(() => deleteCustomMetric(customId(panel.tile.def.key)))}
            onDone={() => {
              setPanel(null);
              setNotice({ text: `${panel.tile.def.label} deleted. Its history is kept.` });
            }}
            onBusy={setConfirming}
            onCancel={() => setPanel(null)}
          />
        ) : panel?.kind === 'widen' ? (
          <ConfirmPanel
            key={panel.tile.def.key}
            title={`Show ${panel.tile.def.label} for all clients?`}
            text={`It joins every client’s Metrics tab, for current and new clients. It can’t go back to ${name} only.`}
            confirm="Show for all clients"
            busyText="Showing…"
            fallback="metric_widen_failed"
            submit={() => showForAll(customId(panel.tile.def.key), !!panel.tile.def.clientId)}
            onDone={() => {
              setPanel(null);
              setNotice({ text: `${panel.tile.def.label} shows for all clients.` });
            }}
            onBusy={setConfirming}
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
 * A new custom metric: name, who it's for (this client only, or all clients), what it is measured as (length or weight
 * convert to each viewer's units; percent; or a number with its own label), the allowed range in the coach's units,
 * and decimals. It also joins the scan form.
 */
type Added = Extract<Awaited<ReturnType<typeof addCustomMetric>>, { ok: true }>;

/** Where a new metric starts: for this client only (spec: the safer, smaller blast radius), measured as a length. */
export const NEW_METRIC_START = { scope: 'client', kind: 'length' } as const satisfies { scope: MetricScope; kind: CustomMetricKind };

export function NewMetricForm({
  id,
  units,
  clientFirstName,
  submit,
  onAdded,
  onDirty,
  onBusy,
  onNamed,
}: {
  /** The form's id: its Cancel / Add metric live in the sheet's footer. */
  id: string;
  units: Units;
  clientFirstName: string;
  submit: (metric: CustomMetricInput, scope: MetricScope) => ReturnType<typeof addCustomMetric>;
  onAdded: (label: string, scope: MetricScope, added: Added) => void;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  /** Whether a name is typed: Add metric waits for one. */
  onNamed: (named: boolean) => void;
}) {
  const ref = usePanelFocus();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<MetricScope>(NEW_METRIC_START.scope);
  const [kind, setKind] = useState<CustomMetricKind>(NEW_METRIC_START.kind);
  const [unit, setUnit] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [decimals, setDecimals] = useState('1');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = [name, unit, min, max].some((v) => v.trim() !== '');
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useLayoutEffect(() => onBusy(busy), [busy, onBusy]); // before the button says so: Esc right then must not close
  const named = name.trim() !== '';
  useEffect(() => onNamed(named), [named, onNamed]);
  const shownUnit = rangeUnit(kind, unit, units);
  const withUnit = (label: string) => (shownUnit ? `${label} (${shownUnit})` : label);

  async function add() {
    if (!named) return;
    const lo = Number(min.trim().replace(',', '.'));
    const hi = Number(max.trim().replace(',', '.'));
    if (min.trim() === '' || max.trim() === '' || !Number.isFinite(lo) || !Number.isFinite(hi)) {
      setError('measure_range_not_numbers');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await submit({ name, kind, unitLabel: unit, min: lo, max: hi, decimals: Number(decimals) }, scope);
      if (outcome.ok) onAdded(name.trim(), scope, outcome);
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
      id={id}
      className={styles.newMetricForm}
      aria-label="New metric"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <TextField label="Metric name" {...notAContact('metric-title')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <MetricScopeChoice scope={scope} onChange={setScope} clientFirstName={clientFirstName} />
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
    </form>
  );
}

/** Rename a custom metric, the coach's or one the client made (its values, unit and range stay). */
function RenameMetricForm({
  tile,
  submit,
  onDone,
  onCancel,
  onDirty,
  onBusy,
}: {
  tile: MetricTile;
  submit: (name: string) => Promise<Outcome>;
  onDone: (name: string) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
}) {
  const ref = usePanelFocus();
  const [name, setName] = useState(tile.def.label);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== tile.def.label;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useLayoutEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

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

/**
 * A question in place under the list: "Delete Hip?" (archived, so its history stays but its tile and scan form field
 * go) or "Show Biceps for all clients?".
 */
function ConfirmPanel({
  title,
  text,
  confirm,
  busyText,
  danger = false,
  fallback,
  submit,
  onDone,
  onBusy,
  onCancel,
}: {
  title: string;
  text: string;
  confirm: string;
  busyText: string;
  danger?: boolean;
  fallback: ErrorCode;
  submit: () => Promise<Outcome>;
  onDone: () => void;
  onBusy: (busy: boolean) => void;
  onCancel: () => void;
}) {
  const ref = usePanelFocus();
  const textId = useId();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const outcome = await submit();
      if (outcome.ok) onDone();
      else setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={ref} className={styles.newMetricForm} role="alertdialog" aria-label={title} aria-describedby={textId}>
      <p className={styles.deleteTitle}>{title}</p>
      <p id={textId} className={styles.scopeSub}>
        {text}
      </p>
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.switchActions}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={() => void run()} pending={busy}>
          {busy ? busyText : confirm}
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
