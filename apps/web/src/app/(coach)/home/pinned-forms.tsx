'use client';

import { useState } from 'react';
import { addPin, movePin, pinnedFirst, removePin, type ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, ListRow, RowList } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { FormIcon } from '@/components/forms/form-icons';
import { FillInDialog } from '@/components/forms/fill-in-dialog';
import { UndoToast } from '@/components/forms/undo-toast';
import formStyles from '@/components/forms/forms.module.css';
import type { PickClient } from '@/components/forms/client-pick';
import { failureCode } from '@/lib/action-errors';
import { pinForm, setPinOrder, unpinForm } from '../assessments/forms/pin-actions';
import { PinnedFormsSheet, type PinNotice } from './pinned-forms-sheet';
import styles from './home.module.css';

/** A form template as the card and the sheet need it: "4 sections · 33 questions", or null when it can't be opened. */
export type PinForm = { id: string; name: string; outline: string | null };

type Result = { ok: true } | { ok: false; code: ErrorCode };

/**
 * Home's "Pinned forms" card (2026-11-28, coach feedback; mockup home-pinned-forms): the coach's own pinned forms in
 * his order. Fill in asks who it is for (a client, or someone new by name; the same "Who is it for?" as Assessments ›
 * Forms › Fill in myself) and opens the in-person fill-in screen. ⋯ has Unpin, Move up and Move down; Edit opens
 * "Pinned forms on Home". Every change shows at once and is saved straight away; if the save fails it goes back and
 * says so.
 */
export function PinnedForms({ forms, pins, clients }: { forms: PinForm[]; pins: string[]; clients: PickClient[] }) {
  const [order, setOrder] = useState(pins);
  // Saves still on their way: until they're all back, a refresh from the server doesn't undo what the coach just did.
  const [pending, setPending] = useState(0);
  const [seen, setSeen] = useState(pins.join());
  if (pending === 0 && pins.join() !== seen) {
    setSeen(pins.join());
    setOrder(pins);
  }
  const [editing, setEditing] = useState(false);
  const [filling, setFilling] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [notice, setNotice] = useState<PinNotice | null>(null);
  const { pinned } = pinnedFirst(forms, order);

  /** Shows `next` at once and saves it with `save`; on failure the order goes back to how it was. */
  const change = async (next: string[], save: () => Promise<Result>, text?: string, undo?: () => void) => {
    const before = order;
    setOrder(next);
    setError(null);
    setNotice(text ? { text, undo } : null);
    setPending((n) => n + 1);
    try {
      const r = await save();
      if (!r.ok) {
        setOrder(before);
        setNotice(null);
        setError(r.code);
      }
    } catch (e) {
      setOrder(before);
      setNotice(null);
      setError(failureCode(e, 'form_pin_failed'));
    } finally {
      setPending((n) => n - 1);
    }
  };

  const nameOf = (id: string) => forms.find((f) => f.id === id)?.name ?? 'Form';
  const pin = (id: string, list = order) => {
    const next = addPin(list, id);
    void change(next, () => pinForm(id), `✓ ${nameOf(id)} pinned`, () => unpin(id, next, false));
  };
  /** Unpin, with Undo putting it back in the same place. */
  function unpin(id: string, list = order, withUndo = true) {
    const next = removePin(list, id);
    void change(next, () => unpinForm(id), withUndo ? `${nameOf(id)} unpinned` : undefined, withUndo ? () => restore(id, list) : undefined);
  }
  const restore = (id: string, list: string[]) => {
    void change(list, async () => {
      const r = await pinForm(id);
      return r.ok ? setPinOrder(list) : r;
    });
  };
  const reorder = (ids: string[]) => void change(ids, () => setPinOrder(ids));
  const move = (id: string, by: -1 | 1) => reorder(movePin(order, id, by));
  const sendable = forms.filter((f) => f.outline !== null);

  return (
    <section aria-labelledby="pinned-forms-heading" className={styles.section} data-testid="pinned-forms">
      <div className={styles.sectionHead}>
        <h2 id="pinned-forms-heading" className={styles.sectionHeading}>
          Pinned forms {pinned.length > 0 ? <span className={styles.count}>{pinned.length}</span> : null}
        </h2>
        {pinned.length > 0 ? (
          <Button variant="quiet" size="compact" onClick={() => setEditing(true)} aria-label="Edit pinned forms" phSafe>
            Edit
          </Button>
        ) : null}
      </div>
      {pinned.length === 0 ? (
        <div className={styles.pinEmpty}>
          <p className={styles.empty}>Pin forms you fill in during sessions</p>
          <Button variant="secondary" size="compact" onClick={() => setEditing(true)} aria-label="Edit pinned forms" phSafe>
            Edit
          </Button>
        </div>
      ) : (
        <RowList aria-label="Pinned forms">
          {pinned.map((f, i) => (
            <ListRow
              key={f.id}
              title={<span data-testid="pinned-form-name">{f.name}</span>}
              leading={
                <span className={formStyles.rowIcon}>
                  <FormIcon size={20} />
                </span>
              }
              meta={<span data-ph-safe="">{f.outline ?? "Can't open this form"}</span>}
              action={
                <Button
                  variant="quiet"
                  size="compact"
                  onClick={() => setFilling(f.id)}
                  disabled={f.outline === null}
                  disabledReason="This form was saved by a newer version. Reload the page."
                  aria-label={`Fill in ${f.name}`}
                >
                  Fill in
                </Button>
              }
              more={
                <MoreMenu
                  label={`More for ${f.name}`}
                  items={[
                    { label: 'Unpin', onSelect: () => unpin(f.id) },
                    { label: 'Move up', onSelect: () => move(f.id, -1), disabled: i === 0 },
                    { label: 'Move down', onSelect: () => move(f.id, 1), disabled: i === pinned.length - 1 },
                  ]}
                />
              }
              itemProps={{ 'data-testid': 'pinned-form-row' }}
            />
          ))}
        </RowList>
      )}
      {error && !editing ? <ErrorText code={error} /> : null}
      {editing ? (
        <PinnedFormsSheet
          forms={forms}
          pins={order}
          notice={notice}
          error={error}
          onPin={(id) => pin(id)}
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
