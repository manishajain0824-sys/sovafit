'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { PROGRAM_WEEKS_MAX, ProgramInput, codeForMessage, type ErrorCode } from '@caltracker/shared';
import { ReloadButton } from '@/components/reload-button';
import { SaveStatus } from '@/components/save-status';
import { Button, Card, errorFromText, ErrorText, notAContact, TextAreaField, TextField } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { fingerprint, reloadAfterDeploy } from '@/lib/page-draft';
import { RestoredNote, usePageDraft } from '@/lib/use-page-draft';
import { countSlotsBeyondWeek, updateProgram } from '../actions';
import type { Program } from './program-grid';
import { shrinkWarning } from './shrink-warning';
import styles from '../programs.module.css';
import { openLayer } from '@/lib/open-layer';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';

/** TextField's `error` is optional, not `string | undefined` (exactOptionalPropertyTypes). */
const errorProp = (message: string | undefined, fallback: ErrorCode = 'field_format') => (message ? { error: errorFromText(message, fallback) } : {});

/** The program's name, length and description, with "Save details" (shrinking asks first). */
export function ProgramDetails({
  program,
  weeks,
  onSaved,
}: {
  program: Program;
  /** The saved length; the field follows it when "+ Add week" changes it. */
  weeks: number;
  onSaved: (details: { name: string; description: string | null }, weeks: number, removed: number, expected: number) => void;
}) {
  const [name, setName] = useState(program.name);
  const [description, setDescription] = useState(program.description ?? '');
  const [weeksText, setWeeksText] = useState(String(program.weeks));
  const [errors, setErrors] = useState<Partial<Record<'name' | 'description' | 'weeks', string>>>({});
  const [formError, setFormError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<{ input: ProgramInput; count: number } | null>(null);
  const [saved, setSaved] = useState({ name: program.name, description: program.description ?? '' });
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  const [shownWeeks, setShownWeeks] = useState(weeks);
  if (shownWeeks !== weeks) {
    setShownWeeks(weeks);
    setWeeksText(String(weeks));
  }
  useEffect(() => {
    if (confirm && dialogRef.current) openLayer(dialogRef.current);
  }, [confirm]);
  const dirty = name !== saved.name || description !== saved.description || weeksText !== String(weeks);
  // Back, a link or closing the tab with unsaved details asks first.
  const guard = useUnsavedGuard(dirty, { message: 'The program’s name, length or description isn’t saved yet.', parentHref: '/programs' });
  // Unsaved details survive a reload, a deploy's automatic one included (lib/page-draft.ts).
  type Details = { name: string; description: string; weeks: string };
  const draft = usePageDraft<Details>({
    scope: 'program-details',
    base: fingerprint(JSON.stringify([saved.name, saved.description, weeks])),
    value: { name, description, weeks: weeksText },
    dirty,
    parse: (raw) => {
      const v = raw as Partial<Details> | null;
      return v && typeof v.name === 'string' && typeof v.description === 'string' && typeof v.weeks === 'string' ? { name: v.name, description: v.description, weeks: v.weeks } : null;
    },
    onRestore: (v) => {
      setName(v.name);
      setDescription(v.description);
      setWeeksText(v.weeks);
    },
  });
  /** A failed call's code; after a deploy the page reloads itself once instead (the draft comes back). */
  const failed = (e: unknown, fallback: ErrorCode) => {
    const code = failureCode(e, fallback);
    if (code === 'stale_deploy' && reloadAfterDeploy()) return;
    setFormError(code);
  };

  async function save(input: ProgramInput, expected: number) {
    setPending(true);
    setFormError(null);
    try {
      const outcome = await updateProgram(program.id, input);
      if (!outcome.ok) {
        setFormError(outcome.code);
        return;
      }
      setSaved({ name, description });
      setSavedAt(Date.now());
      onSaved({ name: input.name, description: input.description }, input.weeks, outcome.removedSlots, expected);
    } catch (e) {
      failed(e, 'save_failed');
    } finally {
      setPending(false);
      dialogRef.current?.close();
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = ProgramInput.safeParse({
      name,
      description: description.trim() === '' ? null : description,
      weeks: weeksText.trim() === '' ? Number.NaN : Number(weeksText),
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === 'name' || key === 'description' || key === 'weeks') && !next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    // Shrinking removes the workouts in the cut weeks: say how many first (Review Focus 5).
    if (parsed.data.weeks < weeks) {
      setPending(true);
      let count: number;
      try {
        count = await countSlotsBeyondWeek(program.id, parsed.data.weeks);
      } catch (e) {
        setPending(false);
        failed(e, 'program_weeks_check_failed');
        return;
      }
      setPending(false);
      if (count > 0) {
        setConfirm({ input: parsed.data, count });
        return;
      }
    }
    await save(parsed.data, 0);
  }

  return (
    <Card className={styles.detailsCard}>
      <form className={styles.detailsForm} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="Program name"
          {...notAContact('program-title')}
          autoCorrect="off"
          spellCheck={false}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          {...errorProp(errors.name, 'program_name_required')}
          className={styles.nameField}
        />
        {/* A changed length gets its own Save right beside the field, instead of waiting for "Save details" below. */}
        <div className={styles.weeksGroup}>
          <TextField
            label="Weeks"
            type="number"
            inputMode="numeric"
            min={1}
            max={PROGRAM_WEEKS_MAX}
            value={weeksText}
            onChange={(e) => setWeeksText(e.target.value)}
            {...errorProp(errors.weeks)}
            className={styles.weeksField}
          />
          {weeksText !== String(weeks) ? (
            <Button type="submit" pending={pending && !confirm} data-ph-capture-attribute-label="program_save_weeks">
              Save weeks
            </Button>
          ) : null}
        </div>
        <TextAreaField
          label="Description"
          value={description}
          maxLength={2000}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
          className={styles.descriptionField}
        />
        {errors.description ? <ErrorText code={codeForMessage(errors.description, 'field_format')}>{errors.description}</ErrorText> : null}
        <div className={cx(styles.fullRow, styles.detailsSave)}>
          <Button type="submit" variant="secondary" pending={pending && !confirm} data-ph-capture-attribute-label="program_save">
            {pending && !confirm ? 'Saving…' : 'Save details'}
          </Button>
          {/* The page's own status line says "All changes saved", so this one only flags edits and shows the tick. */}
          <SaveStatus pending={pending && !confirm} dirty={dirty} everSaved={false} savedAt={savedAt} />
          {formError ? <ErrorText code={formError} /> : null}
          {formError === 'stale_deploy' ? <ReloadButton className={styles.smallButton} /> : null}
          <RestoredNote
            draft={draft}
            onDiscard={() => {
              setName(saved.name);
              setDescription(saved.description);
              setWeeksText(String(weeks));
            }}
          />
        </div>
      </form>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        onClose={() => setConfirm(null)}
      >
        <h2 id={titleId} className={styles.dialogTitle}>Remove workouts?</h2>
        <p id={bodyId} className={styles.dialogBody}>
          {confirm ? shrinkWarning(weeks, confirm.input.weeks, confirm.count) : null}
        </p>
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => dialogRef.current?.close()} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => {
              if (confirm) void save(confirm.input, confirm.count);
            }} pending={pending}>
            {pending ? 'Saving…' : 'Remove and save'}
          </Button>
        </div>
      </dialog>
      {guard.prompt}
    </Card>
  );
}
