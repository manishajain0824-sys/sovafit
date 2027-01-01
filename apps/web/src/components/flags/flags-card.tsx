'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { flagPlace, openFlagsNewestFirst, type BodyRegionId, type ClientFlag, type ErrorCode, type IsoDate } from '@caltracker/shared';
import { Button, Card, ErrorText } from '@/components/ui';
import { flagPins, type RegionSide } from '@/components/body-map/state';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { markFlagsSeen, setFlagResolved } from '@/app/(coach)/clients/[clientId]/flags-actions';
import { FlagCalloutMap, FlagLabelWords, calloutLayoutFor, measureLabel } from './flag-callout-map';
import { FlagList } from './flag-list';
import { FlagSheet, type FlagStart } from './flag-sheet';
import styles from './flags.module.css';

/**
 * The "Limitations & injuries" card (boards AS9, AS1): a small front and back body map with the open flags as numbered
 * pins (labelled beside the figure when the card is wide enough: FlagCalloutMap), the flag list (Resolve, a collapsed Resolved), and "+ Flag". Tapping a body part opens "New flag" for it.
 * The same card goes on the Overview and on the Limitations & injuries tab. `id="limitations"` is the anchor the
 * builder's reminder links to.
 */
export function FlagsCard({
  clientId,
  assessmentId,
  clientName,
  flags,
  readOnly,
  today,
  className,
  icon,
}: {
  /** Null for someone not in the app yet (an in-person assessment's step, AS4): flags go with `assessmentId`. */
  clientId: string | null;
  assessmentId?: string | undefined;
  clientName: string;
  flags: readonly ClientFlag[];
  readOnly: boolean;
  today: IsoDate;
  className?: string | undefined;
  /** The Overview's icon box before the title. */
  icon?: ReactNode;
}) {
  const [sheet, setSheet] = useState<{ start: FlagStart } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ text: string; undo: ClientFlag | null } | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [, startSave] = useTransition();
  const mapNoteId = useId();
  const open = openFlagsNewestFirst(flags);
  const frontFlags = new Set(flagPins(open, 'front').flatMap((p) => (p.group ? [p.group] : [])));
  // Labels beside the figures only where every one fits whole: measure them against the card (the key otherwise).
  const bodyRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<'key' | 'beside' | 'outside'>('key');
  // One labelled pin per flag, in list order, for the narrow card's key.
  const keyPins = [...flagPins(open, 'front'), ...flagPins(open, 'back')]
    .filter((p, i, all) => p.short && all.findIndex((q) => q.group === p.group) === i)
    .sort((a, b) => Number(a.label) - Number(b.label));
  const firstName = clientName.trim().split(/\s+/)[0] || 'Client';
  // The client added or changed a flag (the iPhone app): showing the card is the coach seeing it, so it leaves Home ›
  // Needs attention (like opening a submitted form).
  // (A person not linked yet, clientId null, has no app to change flags from.)
  const unseen = !readOnly && clientId !== null && flags.some((f) => f.clientChange && !f.coachSeen);
  const labelsKey = keyPins.map((p) => p.title).join('|');
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const ctx = document.createElement('canvas').getContext('2d');
    const update = () => {
      // The labels' real font (the key and the callouts share the caption token, which is larger on a phone).
      const probe = body.querySelector('[data-testid="flag-key"] li') ?? body;
      const style = getComputedStyle(probe);
      const widest = ctx ? Math.max(0, ...keyPins.map((p) => measureLabel(p, style.fontFamily, parseFloat(style.fontSize) || 16, ctx))) : 0;
      setLayout(calloutLayoutFor(body.clientWidth, widest));
    };
    update();
    const watch = new ResizeObserver(update);
    watch.observe(body);
    return () => watch.disconnect();
    // keyPins is rebuilt every render; its labels are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labelsKey]);
  useEffect(() => {
    if (unseen && clientId !== null) void markFlagsSeen(clientId).catch(() => {});
  }, [unseen, clientId]);

  function setResolved(flag: ClientFlag, resolved: boolean) {
    setError(null);
    setBusyId(flag.id);
    startSave(async () => {
      try {
        const outcome = await setFlagResolved(flag.id, resolved, today);
        if (!outcome.ok) return setError(outcome.code);
        setStatus(resolved ? { text: `${flagPlace(flag)} moved to Resolved.`, undo: flag } : { text: `${flagPlace(flag)} is open again.`, undo: null });
      } catch (e) {
        setError(failureCode(e, 'save_offline'));
      } finally {
        setBusyId(null);
      }
    });
  }

  const openSheet = (start: FlagStart) => {
    setStatus(null);
    setSheet({ start });
  };

  return (
    <Card id="limitations" tabIndex={-1} className={cx(styles.card, className)} aria-labelledby="limitations-heading" data-testid="flags-card">
      <div className={styles.cardHead} data-card-head={icon ? '' : undefined}>
        {icon}
        <h2 id="limitations-heading" className={styles.heading}>
          Limitations &amp; injuries
        </h2>
        {readOnly ? null : (
          <Button variant="quiet" size="compact" onClick={() => openSheet(null)} phSafe data-ph-capture-attribute-label="flag_add">
            + Flag
          </Button>
        )}
      </div>
      <div ref={bodyRef} className={styles.cardBody} data-layout={layout}>
      <div className={styles.figures} data-figures="">
      <div className={styles.maps} data-flag-maps="">
        {(['front', 'back'] as const).map((view) => (
          <FlagCalloutMap
            key={view}
            view={view}
            // Each flag is labelled once: on the front when it shows there, else on the back.
            skip={view === 'back' ? frontFlags : undefined}
            outward={view === 'front' ? 'left' : 'right'}
            label={readOnly ? (view === 'front' ? 'Front of body' : 'Back of body') : view === 'front' ? 'Flag a body part on the front' : 'Flag a body part on the back'}
            pins={flagPins(open, view)}
            describedBy={readOnly ? undefined : mapNoteId}
            {...(readOnly ? {} : { onTap: (hit: { id: BodyRegionId; side: RegionSide } | null) => openSheet(hit ? { region: hit.id, side: hit.side } : null) })}
          />
        ))}
      </div>
      {/* A narrow card has no room beside the figures: the same short labels go in a key under them. */}
      {keyPins.length > 0 ? (
        <ol className={styles.key} aria-hidden="true" data-testid="flag-key">
          {keyPins.map((p) => (
            <li key={p.key} className={styles.keyItem} title={p.title}>
              <FlagLabelWords pin={p} />
            </li>
          ))}
        </ol>
      ) : null}
      </div>
      {readOnly ? null : (
        <p id={mapNoteId} className={styles.srOnly} data-ph-safe="">
          Opens New flag. Numbers on the map match the list.
        </p>
      )}
      <FlagList flags={flags} clientFirstName={firstName} readOnly={readOnly} busyId={busyId} onResolve={(f) => setResolved(f, true)} onReopen={(f) => setResolved(f, false)} />
      </div>
      {error ? <ErrorText code={error} /> : null}
      <div role="status" className={styles.status}>
        {status ? (
          <>
            <span>{status.text}</span>
            {status.undo ? (
              <button type="button" className={styles.undo} onClick={() => setResolved(status.undo!, false)} data-ph-safe="">
                Undo
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {clientId !== null ? (
        <p className={styles.caption} data-ph-safe="">
          {firstName} sees these flags in the app, but never your notes.
        </p>
      ) : null}
      {sheet ? (
        <FlagSheet
          clientId={clientId}
          assessmentId={assessmentId}
          clientName={clientName}
          start={sheet.start}
          today={today}
          onSaved={(place) => setStatus({ text: `${place} flagged.`, undo: null })}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </Card>
  );
}
