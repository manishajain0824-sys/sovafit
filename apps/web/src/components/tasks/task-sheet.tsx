'use client';

import { useId, useRef, useState, useTransition } from 'react';
import {
  INBODY_TASK_TITLE,
  TASK_KINDS,
  TASK_KIND_LABELS,
  TASK_MAX_CLIENTS,
  TASK_NOTE_MAX_LENGTH,
  TASK_REPEATS,
  TASK_REPEAT_LABELS,
  TASK_TITLE_MAX_LENGTH,
  addDays,
  dueChoiceOf,
  formatPlainDay,
  validateTask,
  type ClientTask,
  type ErrorCode,
  type IsoDate,
  type TaskKind,
  type TaskRepeat,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, TextAreaField, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { ClientCombobox, clientName as comboName, type ComboClient } from '@/components/client-combobox/client-combobox';
import { Segmented } from '@/components/flags/segmented';
import { failureCode } from '@/lib/action-errors';
import { createTasks, taskClientChoices, updateTask } from '@/app/(coach)/clients/[clientId]/tasks-actions';
import { TaskMetaIcon } from './task-icons';
import styles from './tasks.module.css';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * "New task" / "Edit task" (board TK2). Only the task is needed; Due (None, Today, Tomorrow or a date), Repeat (None,
 * Daily, Weekly) and Note are optional. A new task can go to several clients at once: "+ Client" adds more (each gets
 * their own copy). Edit has Delete, which closes this and asks first (no pop-up opens another).
 */
export function TaskSheet({
  clientId,
  clientName,
  task,
  today,
  onSaved,
  onDelete,
  onClose,
}: {
  clientId: string;
  clientName: string;
  /** The task being edited, or null for a new one. */
  task: ClientTask | null;
  today: IsoDate;
  onSaved: (statusText: string) => void;
  onDelete?: (() => void) | undefined;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const formId = useId();
  const dateId = useId();
  const editing = task !== null;
  const firstName = clientName.split(/\s+/)[0] || clientName;
  const [title, setTitle] = useState(task?.title ?? '');
  const [note, setNote] = useState(task?.note ?? '');
  const [dueOn, setDueOn] = useState<IsoDate | null>(task?.dueOn ?? null);
  const [picking, setPicking] = useState(() => (task?.dueOn ? dueChoiceOf(task.dueOn, today) === 'date' : false));
  const [repeat, setRepeat] = useState<TaskRepeat>(task?.repeat ?? 'none');
  const [kind, setKind] = useState<TaskKind>(task?.kind ?? 'general');
  const [extra, setExtra] = useState<ComboClient[]>([]);
  const [choices, setChoices] = useState<ComboClient[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: string; error: string } | null>(null);
  const [saveError, setSaveError] = useState<ErrorCode | null>(null);
  const [pending, startSave] = useTransition();

  const choice = dueChoiceOf(dueOn, today);
  const dirty =
    title.trim() !== (task?.title ?? '') ||
    note.trim() !== (task?.note ?? '') ||
    dueOn !== (task?.dueOn ?? null) ||
    repeat !== (task?.repeat ?? 'none') ||
    kind !== (task?.kind ?? 'general') ||
    extra.length > 0;

  function openPicker() {
    setAdding(true);
    if (choices === null) {
      void taskClientChoices().then(
        (list) => setChoices(list),
        () => setChoices([]),
      );
    }
  }

  function submit() {
    setSaveError(null);
    const input = { title, note, dueOn, repeat, kind };
    const checked = validateTask(input, today);
    if (!checked.ok) return setFieldError({ field: checked.field, error: checked.error });
    setFieldError(null);
    startSave(async () => {
      try {
        const ids = [clientId, ...extra.map((c) => c.id)];
        const outcome = editing ? await updateTask(task.id, input, today) : await createTasks(ids, input, today);
        if (!outcome.ok) return setSaveError(outcome.code);
        await ref.current?.close();
        onSaved(editing ? 'Task saved.' : ids.length === 1 ? `Sent to ${firstName}.` : `Sent to ${ids.length} clients.`);
      } catch (e) {
        setSaveError(failureCode(e, 'save_offline'));
      }
    });
  }

  const errorFor = (field: string) =>
    fieldError?.field === field ? (
      <ErrorText code="field_format" id={`${formId}-${field}-error`}>
        {fieldError.error}
      </ErrorText>
    ) : null;

  const picked = new Set([clientId, ...extra.map((c) => c.id)]);
  const pickable = (choices ?? []).filter((c) => !picked.has(c.id));
  const dueChip = (value: 'none' | 'today' | 'tomorrow', label: string, to: IsoDate | null) => (
    <button
      type="button"
      className={styles.chip}
      aria-pressed={choice === value && !picking}
      onClick={() => {
        setPicking(false);
        setDueOn(to);
      }}
    >
      {label}
    </button>
  );

  return (
    <AdaptiveDialog
      ref={ref}
      historyId={editing ? `task-edit-${task.id}` : 'task-new'}
      title={editing ? 'Edit task' : 'New task'}
      titleSafe
      subtitle={editing ? clientName : 'Assign to'}
      onClose={onClose}
      dirty={dirty}
      discardText="The task isn’t saved yet."
      busy={pending}
      noKeyboardOnTouch
      footer={
        editing ? (
          <>
            <Button
              variant="secondary"
              className={styles.deleteButton}
              disabled={pending}
              onClick={() => {
                void ref.current?.close().then(() => onDelete?.());
              }}
              phSafe
            >
              Delete
            </Button>
            <Button type="submit" form={formId} pending={pending} phSafe data-ph-capture-attribute-label="task_save">
              {pending ? 'Saving…' : 'Save'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
              Cancel
            </Button>
            <Button type="submit" form={formId} pending={pending} phSafe data-ph-capture-attribute-label="task_assign">
              {pending ? 'Sending…' : 'Assign task'}
            </Button>
          </>
        )
      }
    >
      <form
        id={formId}
        className={styles.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editing ? null : (
          <div className={styles.assignees}>
            <ul className={styles.people} aria-label="Assign to">
              <li className={styles.person}>
                <span className={styles.avatar} aria-hidden="true">
                  {initials(clientName)}
                </span>
                {clientName}
              </li>
              {extra.map((c) => (
                <li key={c.id} className={styles.person}>
                  <span className={styles.avatar} aria-hidden="true">
                    {initials(comboName(c))}
                  </span>
                  {comboName(c)}
                  <button type="button" className={styles.personRemove} aria-label={`Remove ${comboName(c)}`} onClick={() => setExtra((list) => list.filter((x) => x.id !== c.id))}>
                    ×
                  </button>
                </li>
              ))}
              {adding || extra.length + 1 >= TASK_MAX_CLIENTS ? null : (
                <li>
                  <button type="button" className={styles.addClient} onClick={openPicker} data-ph-safe="">
                    + Client
                  </button>
                </li>
              )}
            </ul>
            {adding ? (
              choices === null ? (
                <p className={styles.caption} data-ph-safe="">
                  Loading clients…
                </p>
              ) : pickable.length === 0 ? (
                <p className={styles.caption} data-ph-safe="">
                  No other clients to add.
                </p>
              ) : (
                <div className={styles.pickRow}>
                  <ClientCombobox
                    clients={pickable}
                    label="Add a client"
                    placeholder="Search clients"
                    emptyOnPick
                    onPick={(c) => setExtra((list) => (list.some((x) => x.id === c.id) ? list : [...list, c]))}
                    className={styles.combo}
                  />
                  <Button variant="quiet" size="compact" onClick={() => setAdding(false)} phSafe>
                    Done
                  </Button>
                </div>
              )
            ) : null}
          </div>
        )}

        {/* An InBody scan task opens the scan form in the client's app; saving the scan completes it. */}
        <Segmented
          label="Type"
          options={TASK_KINDS.map((k) => ({ value: k, label: TASK_KIND_LABELS[k] }))}
          value={kind}
          onChange={(v) => {
            const next = v as TaskKind;
            setKind(next);
            if (next === 'inbody_scan' && title.trim() === '') setTitle(INBODY_TASK_TITLE);
          }}
        />
        {kind === 'inbody_scan' ? (
          <p className={styles.caption} data-ph-safe="">
            {`${firstName} taps it to open the InBody scan form. Saving the scan marks it done.`}
          </p>
        ) : null}

        <TextAreaField
          label="Task"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={TASK_TITLE_MAX_LENGTH}
          rows={2}
          placeholder="Send me a photo of your fridge"
          aria-invalid={fieldError?.field === 'title' ? true : undefined}
          aria-describedby={fieldError?.field === 'title' ? `${formId}-title-error` : undefined}
        />
        {errorFor('title')}

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>
            <span data-ph-safe="">Due</span>
            <span className={styles.optional} data-ph-safe="">
              optional
            </span>
          </legend>
          <div className={styles.chips}>
            {dueChip('none', 'None', null)}
            {dueChip('today', 'Today', today)}
            {dueChip('tomorrow', 'Tomorrow', addDays(today, 1))}
            <button
              type="button"
              className={styles.chip}
              aria-pressed={choice === 'date' || picking}
              aria-controls={dateId}
              onClick={() => setPicking(true)}
            >
              <TaskMetaIcon icon="calendar" />
              {choice === 'date' && dueOn ? formatPlainDay(dueOn) : 'Pick a date'}
            </button>
          </div>
          {picking ? (
            <TextField
              id={dateId}
              label="Due date"
              type="date"
              value={dueOn ?? ''}
              min="2000-01-01"
              max="2100-12-31"
              onChange={(e) => setDueOn(e.target.value || null)}
            />
          ) : null}
          {errorFor('dueOn')}
        </fieldset>

        <div className={styles.labelled}>
          <span className={styles.optional} data-ph-safe="">
            optional
          </span>
          <Segmented
            label="Repeat"
            options={TASK_REPEATS.map((r) => ({ value: r, label: TASK_REPEAT_LABELS[r] }))}
            value={repeat}
            onChange={(v) => setRepeat(v as TaskRepeat)}
          />
        </div>
        {repeat !== 'none' ? (
          <p className={styles.caption} data-ph-safe="">
            {dueOn ? `Comes back ${repeat === 'daily' ? 'every day' : 'every week'} from ${formatPlainDay(dueOn)}.` : `Comes back ${repeat === 'daily' ? 'every day' : 'every week'} from today.`}
          </p>
        ) : null}
        {errorFor('repeat')}

        <div className={styles.labelled}>
          <span className={styles.optional} data-ph-safe="">
            optional
          </span>
          <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={TASK_NOTE_MAX_LENGTH} placeholder={`Add a note for ${firstName}`} />
        </div>
        {errorFor('note')}
        {saveError ? <ErrorText code={saveError} /> : null}
      </form>
    </AdaptiveDialog>
  );
}
