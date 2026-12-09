'use client';

import { useRef, useState } from 'react';
import {
  MAX_SECTION_TYPES,
  MAX_SECTION_TYPE_NAME,
  errorMessage,
  sectionTypesFromRow,
  sectionTypesProblem,
  type ErrorCode,
  type SectionType,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, notAContact, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { saveSectionTypes } from '@/app/(coach)/workouts/section-types-actions';
import styles from './builder.module.css';

const EXAMPLES = ['Mobility', 'Prehab', 'Activation', 'Conditioning'];

/** A row being edited: a stable key, so renaming doesn't move focus. */
type Row = SectionType & { key: number };

/**
 * "Section types" (coach feedback #9): what "+ Section" offers, for every workout in the workspace. Rename a type in
 * place, Shown / Hidden switches it in or out of the menu (kept in the list), ↑ / ↓ reorder it, × removes it, and
 * "Add type" adds one. "Use the built-in five" puts back Warm-Up, Core, Main, Finisher and Cool-down. Workouts already
 * built keep their sections. Save writes the whole list (saveSectionTypes); Cancel leaves it, asking first once
 * something changed.
 */
export function SectionTypesDialog({
  initial,
  onSaved,
  onClose,
}: {
  initial: readonly SectionType[];
  onSaved: (types: SectionType[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const nextKey = useRef(initial.length);
  const [rows, setRows] = useState<Row[]>(() => initial.map((t, key) => ({ ...t, key })));
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const types = rows.map(({ name, shown }) => ({ name, shown }));
  const dirty = JSON.stringify(types) !== JSON.stringify(initial.map(({ name, shown }) => ({ name, shown })));
  const problem = sectionTypesProblem(types);
  const full = rows.length >= MAX_SECTION_TYPES;
  // An example that isn't in the list already.
  const taken = new Set(rows.map((r) => r.name.trim().toLocaleLowerCase('en')));
  const example = EXAMPLES.find((x) => !taken.has(x.toLocaleLowerCase('en'))) ?? 'Prehab';

  const update = (key: number, patch: Partial<SectionType>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (at: number, delta: -1 | 1) =>
    setRows((r) => {
      const out = [...r];
      const [row] = out.splice(at, 1);
      out.splice(at + delta, 0, row!);
      return out;
    });
  const addDraft = () => {
    const name = draft.trim();
    if (!name || full) return;
    setRows((r) => [...r, { name, shown: true, key: nextKey.current++ }]);
    setDraft('');
  };

  async function save() {
    if (pending || problem) return;
    setPending(true);
    setError(null);
    try {
      const outcome = await saveSectionTypes(types);
      if (outcome.ok) {
        const saved = outcome.types;
        void ref.current?.close().then(() => onSaved(saved));
        return;
      }
      setError(outcome.code);
    } catch (e) {
      setError(failureCode(e, 'section_types_save_failed'));
    } finally {
      setPending(false);
    }
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="section-types"
      title="Section types"
      titleSafe
      subtitle="What + Section offers, for all your workouts. Workouts you've built keep their sections."
      onClose={onClose}
      dirty={dirty}
      busy={pending}
      noKeyboardOnTouch
      fullScreenOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            pending={pending}
            aria-disabled={problem !== null || undefined}
            data-ph-capture-attribute-label="workout_section_types_save"
            phSafe
          >
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className={styles.typesBody}>
        <div className={styles.typesHead}>
          <span className={styles.caption}>{rows.length === 1 ? '1 type' : `${rows.length} types`}</span>
          <button
            type="button"
            className={styles.typesReset}
            onClick={() => setRows(sectionTypesFromRow(null).map((t) => ({ ...t, key: nextKey.current++ })))}
          >
            Use the built-in five
          </button>
        </div>
        <ol className={styles.typesList}>
          {rows.map((row, i) => {
            const label = row.name.trim() || 'this type';
            return (
              <li key={row.key} className={styles.typesRow} data-hidden={row.shown ? undefined : ''}>
                <input
                  type="text"
                  aria-label="Section type name"
                  {...notAContact('section-type')}
                  maxLength={MAX_SECTION_TYPE_NAME}
                  className={`${styles.input} ${styles.typesName}`}
                  value={row.name}
                  aria-invalid={row.name.trim() === '' || undefined}
                  onChange={(e) => update(row.key, { name: e.target.value })}
                />
                <button
                  type="button"
                  className={styles.typesShown}
                  aria-pressed={row.shown}
                  aria-label={`Show ${label} in the menu`}
                  onClick={() => update(row.key, { shown: !row.shown })}
                >
                  <span aria-hidden="true">{row.shown ? 'Shown' : 'Hidden'}</span>
                </button>
                <span className={styles.typesTools}>
                  <button type="button" className={styles.reorderArrow} aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button
                    type="button"
                    className={styles.reorderArrow}
                    aria-label={`Move ${label} down`}
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <span aria-hidden="true">↓</span>
                  </button>
                  <button
                    type="button"
                    className={styles.reorderArrow}
                    aria-label={`Remove ${label}`}
                    onClick={() => setRows((r) => r.filter((x) => x.key !== row.key))}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        {rows.length === 0 ? <p className={styles.caption}>No types: + Section offers only Custom….</p> : null}
        <form
          className={styles.typesAdd}
          onSubmit={(e) => {
            e.preventDefault();
            addDraft();
          }}
        >
          <input
            type="text"
            aria-label="New section type"
            placeholder={`New type, e.g. ${example}`}
            {...notAContact('new-section-type')}
            maxLength={MAX_SECTION_TYPE_NAME}
            className={styles.input}
            value={draft}
            disabled={full}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={full || draft.trim() === ''} phSafe>
            Add type
          </Button>
        </form>
        {full ? <p className={styles.caption}>Use at most {MAX_SECTION_TYPES} section types.</p> : null}
        {problem ? (
          <ErrorText code="section_types_invalid" safe={false}>
            {problem}
          </ErrorText>
        ) : null}
        {error ? <ErrorText code={error}>{errorMessage(error)}</ErrorText> : null}
      </div>
    </AdaptiveDialog>
  );
}
