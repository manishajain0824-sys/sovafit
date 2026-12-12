'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { addPin, movePin, pinnedFirst, removePin, type ErrorCode } from '@caltracker/shared';
import { Button, ButtonLink, ErrorText, ListRow, RowList } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { MoreMenu } from '@/components/more-menu';
import { ClipboardTicksIcon } from '@/components/forms/form-icons';
import { FillInDialog } from '@/components/forms/fill-in-dialog';
import { UndoToast } from '@/components/forms/undo-toast';
import formStyles from '@/components/forms/forms.module.css';
import type { PickClient } from '@/components/forms/client-pick';
import { failureCode } from '@/lib/action-errors';
import { NAV_ICONS } from '@/app/(coach)/nav-icons';
import { pinForm, setPinOrder, unpinForm } from '@/app/(coach)/assessments/forms/pin-actions';
import { PinnedFormsSheet, type PinNotice } from './pinned-forms-sheet';
import styles from './home.module.css';

/** A form template as the card and the sheet need it: "4 sections · 33 questions", or null when it can't be opened. */
export type PinForm = { id: string; name: string; outline: string | null };

type Result = { ok: true } | { ok: false; code: ErrorCode };

/** The card shows this many pins first, then "Show all N". */
const SHOWN = 5;
/** Never a real list of pins: makes the card take the server's order on its next render. */
const STALE = '\u0000stale';

/**
 * Home's "Pinned forms" card (2026-11-28, coach feedback; mockup home-pinned-forms): the coach's own pinned forms in
 * his order. The whole row, or its outlined "Fill in" (2026-12-02, coach feedback: make it obvious, one tap; full width
 * under the row on phones, at the row's end on wider screens), asks who it is
 * for (a client, or a new person by name: FillInDialog, the same "Who is it for?" as Assessments › Forms) and opens
 * the in-person fill-in screen. ⋯ has Unpin, Move up and Move down; Edit opens "Pinned forms on Home". Every change shows
 * at once and is saved straight away. If a save fails, the card says so and shows the order saved on the server.
 */
export function PinnedForms({
  forms,
  pins,
  clients,
  loadFailed = false,
  onRefresh,
  headingEnd,
  listClassName,
}: {
  forms: PinForm[];
  pins: string[];
  clients: PickClient[];
  loadFailed?: boolean;
  /** After the heading's Edit button (the redesigned Home's collapse chevron). */
  headingEnd?: ReactNode;
  /** A class for the list (the redesigned Home draws it flat on its section card). */
  listClassName?: string | undefined;
  /** Reads Home's data again (Home is a shell page: lib/home-data.ts). */
  onRefresh: () => void;
}) {
  const [order, setOrderState] = useState(pins);
  // The order as it is right now, for Undo and the next change (a closure would hold the order of an older render).
  const orderRef = useRef(pins);
  const setOrder = (next: string[]) => {
    orderRef.current = next;
    setOrderState(next);
  };
  // Saves still on their way: until they're all back, a refresh from the server doesn't undo what the coach just did.
  const [pending, setPending] = useState(0);
  const [seen, setSeen] = useState(pins.join());
  if (pending === 0 && pins.join() !== seen) {
    setSeen(pins.join());
    setOrderState(pins);
  }
  useEffect(() => {
    orderRef.current = order;
  }, [order]);
  // While a change is still being saved, leaving or reloading the page asks first (it would be lost).
  useEffect(() => {
    if (pending === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [filling, setFilling] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [notice, setNotice] = useState<PinNotice | null>(null);
  const { pinned } = pinnedFirst(forms, order);
  const pinnedIds = pinned.map((f) => f.id);

  /**
   * Shows `next` at once and saves it with `save`. On a failure the card says so and goes back to what the server has
   * (it reloads the pins; Undo and later taps work from the order as it is then, never an older copy).
   */
  const change = async (next: string[], save: () => Promise<Result>, text?: string, undo?: () => void) => {
    setOrder(next);
    setError(null);
    setNotice(text ? { text, undo } : null);
    setPending((n) => n + 1);
    let failed: ErrorCode | null = null;
    try {
      const r = await save();
      if (!r.ok) failed = r.code;
    } catch (e) {
      failed = failureCode(e, 'form_pin_failed');
    } finally {
      if (failed) {
        setNotice(null);
        setError(failed);
        // Back to the server's order: what it showed last now, and the fresh one once the refresh arrives.
        setSeen(STALE);
        onRefresh();
      }
      setPending((n) => n - 1);
    }
  };

  const nameOf = (id: string) => forms.find((f) => f.id === id)?.name ?? 'Form';
  /** Pin (at place `at`, else at the end). Undo unpins it again. */
  const pin = (id: string, at?: number) => {
    const without = removePin(orderRef.current, id);
    const next = at === undefined ? addPin(without, id) : [...without.slice(0, at), id, ...without.slice(at)];
    void change(next, () => pinForm(id, at), `✓ ${nameOf(id)} pinned`, () => unpin(id, false));
  };
  /** Unpin. Undo puts it back where it was (in one call). */
  function unpin(id: string, withUndo = true) {
    const at = orderRef.current.indexOf(id);
    void change(
      removePin(orderRef.current, id),
      () => unpinForm(id),
      withUndo ? `${nameOf(id)} unpinned` : undefined,
      withUndo ? () => pin(id, Math.max(0, at)) : undefined,
    );
  }
  const reorder = (ids: string[]) => void change(ids, () => setPinOrder(ids));
  // Moves among the forms the coach can see (a pin of a form deleted meanwhile doesn't count as a place).
  const move = (id: string, by: -1 | 1) => reorder(movePin(pinnedIds, id, by));
  const sendable = forms.filter((f) => f.outline !== null);
  const shown = showAll ? pinned : pinned.slice(0, SHOWN);
  /**
   * A form's "Fill in": outlined (secondary), never copper (UI rules §4: "Start assessment" is Home's one copper button).
   * Phones get it full width under the row; wider screens a compact one at the row's end, before ⋯, so the rows stay
   * short and Today stays in view (no icon there: Home's pinned column is narrow, and the name needs the room).
   * Both are drawn; CSS shows the one for the width.
   */
  const fillInButton = (f: PinForm, where: 'row' | 'below') => (
    <Button
      variant="secondary"
      size="compact"
      onClick={() => setFilling(f.id)}
      disabled={f.outline === null}
      disabledReason="This form was saved by a newer version. Reload the page."
      aria-label={`Fill in ${f.name}`}
      data-testid={`pinned-form-fill-in-${where}`}
      className={where === 'row' ? styles.fillInRow : undefined}
    >
      {where === 'below' ? <span className={styles.fillInIcon}>{NAV_ICONS.assessments}</span> : null}
      Fill in
    </Button>
  );
  const fill = (f: PinForm) => (f.outline === null ? undefined : () => setFilling(f.id));

  const edit = (label: string, variant: 'quiet' | 'secondary') => (
    <Button variant={variant} size="compact" onClick={() => setEditing(true)} aria-label={label === 'Edit' ? 'Edit pinned forms' : undefined} phSafe>
      {label}
    </Button>
  );

  return (
    <section aria-labelledby="pinned-forms-heading" className={styles.section} data-testid="pinned-forms" data-pending={pending}>
      <div className={styles.sectionHead}>
        <h2 id="pinned-forms-heading" className={styles.sectionHeading}>
          Pinned forms {pinned.length > 0 ? <span className={styles.count}>{pinned.length}</span> : null}
        </h2>
        {headingEnd ? (
          <span className={styles.sectionHeadEnd}>
            {pinned.length > 0 ? edit('Edit', 'quiet') : null}
            {headingEnd}
          </span>
        ) : pinned.length > 0 ? (
          edit('Edit', 'quiet')
        ) : null}
      </div>
      {loadFailed ? (
        <div className={styles.pinEmpty}>
          <ErrorText code="forms_load_failed" />
          <Button variant="secondary" size="compact" onClick={onRefresh} phSafe>
            Retry
          </Button>
        </div>
      ) : forms.length === 0 ? (
        <div className={styles.pinEmpty}>
          <p className={styles.empty}>No forms yet</p>
          <ButtonLink href="/assessments/forms" variant="secondary" size="compact" phSafe>
            + New form
          </ButtonLink>
        </div>
      ) : pinned.length === 0 ? (
        <div className={styles.pinEmpty}>
          <p className={styles.empty}>Pin forms you fill in during sessions</p>
          {edit('+ Pin a form', 'secondary')}
        </div>
      ) : (
        <>
          <RowList aria-label="Pinned forms" className={listClassName}>
            {shown.map((f, i) => (
              <ListRow
                key={f.id}
                title={<span data-testid="pinned-form-name">{f.name}</span>}
                leading={
                  <span className={cx(formStyles.rowIcon, styles.pinTile)}>
                    <ClipboardTicksIcon />
                  </span>
                }
                meta={<span data-ph-safe="">{f.outline ?? "Can't open this form"}</span>}
                onOpen={fill(f)}
                openLabel={`${f.name}: fill in`}
                action={fillInButton(f, 'row')}
                footer={fillInButton(f, 'below')}
                footerClassName={styles.fillInFooter}
                more={
                  <MoreMenu
                    label={`More for ${f.name}`}
                    sheetOnPhone
                    items={[
                      { label: 'Unpin', onSelect: () => unpin(f.id) },
                      { label: 'Move up', onSelect: () => move(f.id, -1), unavailable: i === 0 },
                      { label: 'Move down', onSelect: () => move(f.id, 1), unavailable: i === pinned.length - 1 },
                    ]}
                  />
                }
                itemProps={{ 'data-testid': 'pinned-form-row' }}
              />
            ))}
          </RowList>
          {pinned.length > SHOWN && !showAll ? (
            <button type="button" className={styles.showAll} onClick={() => setShowAll(true)}>
              Show all {pinned.length}
            </button>
          ) : null}
        </>
      )}
      {error && !editing ? <ErrorText code={error} /> : null}
      {editing ? (
        <PinnedFormsSheet
          forms={forms}
          pins={order}
          notice={notice}
          error={error}
          pending={pending}
          onPin={pin}
          onUnpin={(id) => unpin(id)}
          onReorder={reorder}
          onClose={() => {
            setEditing(false);
            setNotice(null);
          }}
        />
      ) : null}
      {filling ? <FillInDialog forms={sendable} formId={filling} clients={clients} onClose={() => setFilling(null)} /> : null}
      {notice && !editing ? <UndoToast text={notice.text} onUndo={notice.undo} onDone={() => setNotice(null)} /> : null}
    </section>
  );
}
