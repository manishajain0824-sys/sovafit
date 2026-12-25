'use client';

import { Fragment, useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import {
  FORM_MAX_OPTIONS,
  FORM_OPTION_MAX,
  FORM_QUESTION_HELP_MAX,
  FORM_QUESTION_TITLE_MAX,
  FORM_QUESTION_TYPES,
  FORM_TYPE_LABELS,
  followUpParents,
  newOption,
  withQuestionHelp,
  withQuestionType,
  type FormDoc,
  type FormQuestion,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { FlagIcon, TypeIcon } from '@/components/forms/form-icons';
import { SwitchRow } from '@/components/forms/switch-row';
import styles from './builder.module.css';

const num = (v: string): number | undefined => {
  const n = Number(v.replace(',', '.'));
  return v.trim() !== '' && Number.isFinite(n) ? n : undefined;
};

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'left' ? 'M9 2.5 4.5 7 9 11.5' : 'M5 2.5 9.5 7 5 11.5'} />
    </svg>
  );
}

/** Moves one answer to another place. Only the order changes: ids and labels (what sent forms' answers point at) stay. */
export function moveOption<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/**
 * Edit question (board QN3): the question, its type (one chip row of seven), answer chips for a choice (tap to rename,
 * × to remove, + Answer, drag to reorder), the "Other / details" box, Required, a Yes / No's flag, and Follow-up ("Show
 * if <earlier question> is <answer>"). Slider and Number take a range and unit; 0–10 what its ends mean. Full screen on
 * a phone, centred on iPad and desktop. Save hands the question back; the builder autosaves the form.
 */
export function QuestionDialog({
  doc,
  sectionTitle,
  question,
  isNew,
  onSave,
  onClose,
}: {
  doc: FormDoc;
  sectionTitle: string;
  question: FormQuestion;
  isNew: boolean;
  onSave: (q: FormQuestion) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const titleId = useId();
  const helpId = useId();
  const [q, setQ] = useState<FormQuestion>(question);
  const [editing, setEditing] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  // Set while an arrow moves the answer (the node moves in the page, which can blur it for a moment).
  const moving = useRef(false);
  // A press on another answer, an X or "+ Answer" takes the focus before its click arrives. Closing at once would take the
  // arrows away, slide that target from under the pointer and lose the click, so the group closes after the press.
  const pressing = useRef(false);
  const closeAfterPress = useRef<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const down = () => {
      clearTimeout(timer);
      pressing.current = true;
    };
    const up = () => {
      clearTimeout(timer);
      // The click comes in the same turn as the release, so a timer runs after it.
      timer = setTimeout(() => {
        pressing.current = false;
        const id = closeAfterPress.current;
        closeAfterPress.current = null;
        if (id) setEditing((cur) => (cur === id ? null : cur));
      }, 0);
    };
    // A mouse drag also cancels the pointer; that press ends with dragend. A touch that turns into a scroll ends here.
    const cancel = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') up();
    };
    // Touch sends its own mousedown after the pointer is up, so both kinds of press count.
    const downs = ['pointerdown', 'mousedown'] as const;
    const ups = ['pointerup', 'mouseup', 'dragend'] as const;
    downs.forEach((t) => document.addEventListener(t, down, true));
    ups.forEach((t) => document.addEventListener(t, up, true));
    document.addEventListener('pointercancel', cancel, true);
    return () => {
      clearTimeout(timer);
      downs.forEach((t) => document.removeEventListener(t, down, true));
      ups.forEach((t) => document.removeEventListener(t, up, true));
      document.removeEventListener('pointercancel', cancel, true);
    };
  }, []);
  const leaveGroup = (e: FocusEvent<HTMLElement>, id: string) => {
    if (moving.current) return;
    const next = e.relatedTarget;
    if (next instanceof Element && next.closest(`[data-answer-group="${id}"]`)) return;
    if (pressing.current) closeAfterPress.current = id;
    else setEditing((cur) => (cur === id ? null : cur));
  };
  const moveBy = (list: NonNullable<FormQuestion['options']>, from: number, to: number) => {
    const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    moving.current = true;
    setOptions(moveOption(list, from, to));
    requestAnimationFrame(() => {
      // At either end the pressed arrow switches off and can't keep the focus: it goes back to the answer's own field.
      const off = el instanceof HTMLButtonElement && el.disabled;
      const target = off ? document.querySelector<HTMLElement>(`input[data-answer="${list[from]!.id}"]`) : el;
      if (target?.isConnected && document.activeElement !== target) target.focus();
      moving.current = false;
    });
  };
  const [touched, setTouched] = useState(false);
  const parents = followUpParents(doc, q.id);
  const parent = q.showIf ? parents.find((p) => p.id === q.showIf!.questionId) : undefined;
  const choice = q.type === 'single' || q.type === 'multi';
  const titleMissing = q.title.trim() === '';
  const optionsMissing = choice && (q.options ?? []).filter((o) => o.label.trim() !== '').length === 0;
  const dirty = JSON.stringify(q) !== JSON.stringify(question);

  const set = (patch: Partial<FormQuestion>) => setQ((old) => ({ ...old, ...patch }));
  const setOptions = (options: NonNullable<FormQuestion['options']>) => set({ options });

  const save = async () => {
    setTouched(true);
    if (titleMissing || optionsMissing) return;
    const clean: FormQuestion = {
      ...withQuestionHelp(q, q.help ?? ''),
      title: q.title.trim(),
      ...(choice ? { options: (q.options ?? []).map((o) => ({ ...o, label: o.label.trim() })).filter((o) => o.label !== '') } : {}),
    };
    await ref.current?.close();
    onSave(clean);
  };

  const followOn = (on: boolean) => {
    if (!on) {
      const { showIf: _off, ...rest } = q;
      void _off;
      return setQ(rest);
    }
    const p = parents.at(-1);
    if (!p) return;
    set({ showIf: { questionId: p.id, equals: p.type === 'yesno' ? 'yes' : (p.options?.[0]?.id ?? 'yes') } });
  };

  return (
    <AdaptiveDialog
      ref={ref}
      historyId={`edit-question-${q.id}`}
      title={isNew ? 'New question' : 'Edit question'}
      titleSafe
      subtitle={sectionTitle}
      onClose={onClose}
      dirty={dirty && !isNew}
      size="wide"
      fullScreenOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} phSafe>
            Save
          </Button>
        </>
      }
    >
      <div className={styles.editor}>
        <div className={styles.field}>
          <label htmlFor={titleId} className={styles.label}>
            Question
          </label>
          <input
            id={titleId}
            className={styles.input}
            value={q.title}
            maxLength={FORM_QUESTION_TITLE_MAX}
            aria-invalid={touched && titleMissing ? true : undefined}
            aria-describedby={touched && titleMissing ? `${titleId}-e` : undefined}
            onChange={(e) => set({ title: e.target.value })}
            onFocus={(e) => {
              if (isNew) e.target.select();
            }}
          />
          {touched && titleMissing ? (
            <p id={`${titleId}-e`} className={styles.label} style={{ color: 'var(--ct-danger)' }}>
              ⚠ Type the question.
            </p>
          ) : null}
        </div>

        <div className={styles.field}>
          <div className={styles.fieldHead}>
            <label htmlFor={helpId} className={styles.label}>
              Help line <span className={styles.labelNote}>(optional)</span>
            </label>
            <span className={styles.count} data-count="">{`${(q.help ?? '').length}/${FORM_QUESTION_HELP_MAX}`}</span>
          </div>
          <textarea
            id={helpId}
            className={`${styles.input} ${styles.helpInput}`}
            rows={2}
            value={q.help ?? ''}
            maxLength={FORM_QUESTION_HELP_MAX}
            placeholder="Shown under the question."
            onChange={(e) => set({ help: e.target.value })}
          />
        </div>

        <div className={styles.field} role="radiogroup" aria-label="Type">
          <span className={styles.label} aria-hidden="true">
            Type
          </span>
          <div className={styles.types}>
            {FORM_QUESTION_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={q.type === t}
                className={styles.typeChip}
                onClick={() => setQ(withQuestionType(q, t))}
                data-ph-capture-attribute-label={`form_type_${t}`}
              >
                <TypeIcon type={t} size={15} />
                {FORM_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        {choice ? (
          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <span className={styles.label}>Answers</span>
              <span className={styles.label} style={{ fontWeight: 'var(--ct-weight-caption)', color: 'var(--ct-ink-muted)', fontSize: 'var(--ct-size-caption)' }}>
                tap to rename or move
              </span>
            </div>
            <div className={styles.answers}>
              {(q.options ?? []).map((o, i, all) => (
                <Fragment key={o.id}>
                <span
                  className={styles.answer}
                  data-picked={editing === o.id ? '' : undefined}
                  data-answer-group={o.id}
                  draggable={editing !== o.id}
                  data-dragging={dragFrom === i ? '' : undefined}
                  onDragStart={() => setDragFrom(i)}
                  onDragEnd={() => setDragFrom(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragFrom === null || dragFrom === i) return;
                    setOptions(moveOption(q.options ?? [], dragFrom, i));
                    setDragFrom(null);
                  }}
                >
                  {editing === o.id ? (
                    <span className={styles.answerField} data-text={o.label}>
                    <input
                      className={styles.answerInput}
                      size={1}
                      aria-label="Answer"
                      data-answer={o.id}
                      autoFocus
                      value={o.label}
                      maxLength={FORM_OPTION_MAX}
                      onChange={(e) => setOptions((q.options ?? []).map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))}
                      onBlur={(e) => leaveGroup(e, o.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setEditing(null);
                        }
                      }}
                    />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={styles.answerLabel}
                      onClick={() => setEditing(o.id)}
                      aria-label={`Rename ${o.label || 'answer'}`}
                    >
                      {o.label || 'Answer'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.answerRemove}
                    aria-label={`Remove ${o.label || 'answer'}`}
                    onBlur={(e) => leaveGroup(e, o.id)}
                    onClick={() => {
                      setOptions((q.options ?? []).filter((x) => x.id !== o.id));
                      if (editing === o.id) setEditing(null);
                    }}
                  >
                    ✕
                  </button>
                </span>
                {editing === o.id ? (
                  <span className={styles.answerMove} data-answer-group={o.id} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()} role="group" aria-label={`Move ${o.label || 'answer'}`}>
                    <button type="button" className={styles.answerArrow} aria-label={`Move ${o.label || 'answer'} left`} disabled={i === 0} onBlur={(e) => leaveGroup(e, o.id)} onClick={() => moveBy(all, i, i - 1)}>
                      <Chevron dir="left" />
                    </button>
                    <button type="button" className={styles.answerArrow} aria-label={`Move ${o.label || 'answer'} right`} disabled={i === all.length - 1} onBlur={(e) => leaveGroup(e, o.id)} onClick={() => moveBy(all, i, i + 1)}>
                      <Chevron dir="right" />
                    </button>
                  </span>
                ) : null}
                </Fragment>
              ))}
              {(q.options ?? []).length < FORM_MAX_OPTIONS ? (
                <button
                  type="button"
                  className={styles.answerAdd}
                  onClick={() => {
                    const o = newOption({ ...doc, sections: [...doc.sections, { id: '__draft', title: 'x', questions: [q] }] }, '');
                    setOptions([...(q.options ?? []), o]);
                    setEditing(o.id);
                  }}
                >
                  + Answer
                </button>
              ) : null}
            </div>
            {touched && optionsMissing ? (
              <p className={styles.label} style={{ color: 'var(--ct-danger)' }}>
                ⚠ Add at least one answer.
              </p>
            ) : null}
          </div>
        ) : null}

        {q.type === 'yesno' ? (
          <div className={styles.field}>
            <span className={styles.label}>Client sees</span>
            <div className={styles.yesNoPreview} aria-hidden="true">
              <span>Yes</span>
              <span>No</span>
            </div>
          </div>
        ) : null}

        {q.type === 'rating' ? (
          <div className={styles.pair}>
            <label className={styles.field}>
              <span className={styles.label}>0 means</span>
              <input className={styles.input} value={q.minLabel ?? ''} maxLength={30} onChange={(e) => set({ minLabel: e.target.value })} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>10 means</span>
              <input className={styles.input} value={q.maxLabel ?? ''} maxLength={30} onChange={(e) => set({ maxLabel: e.target.value })} />
            </label>
          </div>
        ) : null}

        {q.type === 'slider' || q.type === 'number' ? (
          <div className={styles.pair}>
            <label className={styles.field}>
              <span className={styles.label}>From</span>
              <input className={styles.input} inputMode="decimal" defaultValue={q.min ?? ''} onChange={(e) => set({ min: num(e.target.value) })} />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>To</span>
              <input className={styles.input} inputMode="decimal" defaultValue={q.max ?? ''} onChange={(e) => set({ max: num(e.target.value) })} />
            </label>
            {q.type === 'slider' ? (
              <label className={styles.field}>
                <span className={styles.label}>Step</span>
                <input className={styles.input} inputMode="decimal" defaultValue={q.step ?? 1} onChange={(e) => set({ step: num(e.target.value) ?? 1 })} />
              </label>
            ) : null}
            <label className={styles.field}>
              <span className={styles.label}>Unit</span>
              <input className={styles.input} value={q.unit ?? ''} maxLength={12} placeholder="e.g. h" onChange={(e) => set({ unit: e.target.value })} />
            </label>
          </div>
        ) : null}

        <div className={styles.switches}>
          {choice ? <SwitchRow label="“Other / details” box" help="A short text box after the chips" checked={q.other === true} onChange={(on) => set({ other: on })} /> : null}
          <SwitchRow label="Required" checked={q.required} onChange={(on) => set({ required: on })} />
          {q.type === 'yesno' ? (
            <SwitchRow
              label="Flag for follow-up"
              help="Highlight for you when the answer is Yes"
              icon={<FlagIcon size={14} />}
              checked={q.flag === true}
              onChange={(on) => set({ flag: on })}
            />
          ) : null}
          {parents.length > 0 ? (
            <SwitchRow label="Follow-up" help="Show only after a certain answer" checked={q.showIf !== undefined} onChange={followOn} />
          ) : null}
        </div>

        {q.showIf && parent ? (
          <div className={styles.followBox}>
            <label className={styles.followRow}>
              <span className={styles.label}>Show if</span>
              <select
                className={styles.select}
                value={parent.id}
                onChange={(e) => {
                  const p = parents.find((x) => x.id === e.target.value)!;
                  set({ showIf: { questionId: p.id, equals: p.type === 'yesno' ? 'yes' : (p.options?.[0]?.id ?? 'yes') } });
                }}
              >
                {parents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.followRow} role="radiogroup" aria-label="is">
              <span className={styles.label}>is</span>
              {(parent.type === 'yesno' ? [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] : (parent.options ?? [])).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={q.showIf!.equals === o.id}
                  className={styles.typeChip}
                  onClick={() => set({ showIf: { questionId: parent.id, equals: o.id } })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </AdaptiveDialog>
  );
}
