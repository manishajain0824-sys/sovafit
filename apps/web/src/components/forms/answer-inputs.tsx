'use client';

import { useEffect, useId, useState } from 'react';
import {
  FORM_TEXT_ANSWER_MAX,
  OTHER_CHOICE,
  missingText,
  shownQuestions,
  toggleChoice,
  type FormAnswer,
  type FormAnswers,
  type FormDoc,
  type FormQuestion,
  type FormSection,
} from '@caltracker/shared';
import { CheckIcon } from './form-icons';
import { HelpLine } from './help-line';
import styles from './answer.module.css';

/** A text box that keeps its own text and hands it up a moment after typing stops (each save is one request). */
function DebouncedText({
  value,
  onChange,
  label,
  numeric = false,
  autoFocus = false,
  placeholder,
  describedBy,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  /** The help line's id (and the missing note's), read out after the label. */
  describedBy?: string | undefined;
  numeric?: boolean;
  autoFocus?: boolean;
  placeholder?: string | undefined;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text), 600);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <input
      className={styles.text}
      aria-label={label}
      aria-describedby={describedBy}
      value={text}
      maxLength={FORM_TEXT_ANSWER_MAX}
      inputMode={numeric ? 'decimal' : undefined}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== value) onChange(text);
      }}
    />
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
const unitWord = (u: string | undefined) => (u === 'h' ? 'hours' : (u ?? ''));

/** One question, answerable (board QN7, sized for any screen). Every change goes up at once. */
export function QuestionInput({ q, answer, onChange, missing }: { q: FormQuestion; answer: FormAnswer | undefined; onChange: (a: FormAnswer) => void; missing: boolean }) {
  const titleId = useId();
  const choices = answer?.choices ?? [];
  const errorId = `${titleId}-e`;
  const helpId = `${titleId}-h`;
  const describedBy = [q.help ? helpId : null, missing ? errorId : null].filter(Boolean).join(' ') || undefined;
  const group = { role: q.type === 'multi' ? 'group' : 'radiogroup', 'aria-labelledby': titleId, 'aria-describedby': describedBy } as const;
  return (
    <div className={styles.question} id={`q-${q.id}`} data-follow-up={q.showIf ? '' : undefined} data-missing={missing ? '' : undefined}>
      <p id={titleId} className={styles.title}>
        {q.title}
        {q.required ? null : <span className={styles.optional}> (optional)</span>}
      </p>
      <HelpLine kind="question" text={q.help} id={helpId} />
      {q.type === 'multi' ? <p className={styles.hint}>Pick any</p> : null}

      {q.type === 'single' || q.type === 'multi' ? (
        <>
          <div className={styles.chips} {...group}>
            {[...(q.options ?? []), ...(q.other ? [{ id: OTHER_CHOICE, label: 'Other' }] : [])].map((o) => {
              const on = choices.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  role={q.type === 'multi' ? 'checkbox' : 'radio'}
                  aria-checked={on}
                  className={styles.chip}
                  onClick={() => onChange(toggleChoice(q, answer, o.id))}
                >
                  {on ? <CheckIcon size={14} /> : null}
                  {o.label}
                </button>
              );
            })}
          </div>
          {choices.includes(OTHER_CHOICE) ? (
            <DebouncedText value={answer?.other ?? ''} label={`${q.title}: other`} autoFocus placeholder="Type it here" onChange={(other) => onChange({ choices, other })} />
          ) : null}
        </>
      ) : null}

      {q.type === 'yesno' ? (
        <div className={styles.yesNo} {...group}>
          {([true, false] as const).map((v) => (
            <button key={String(v)} type="button" role="radio" aria-checked={answer?.yes === v} className={styles.big} onClick={() => onChange({ yes: v })}>
              {answer?.yes === v ? <CheckIcon size={15} /> : null}
              {v ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      ) : null}

      {q.type === 'rating' ? (
        <>
          <div className={styles.scale} {...group}>
            {Array.from({ length: 11 }, (_, n) => (
              <button key={n} type="button" role="radio" aria-checked={answer?.n === n} className={styles.box} onClick={() => onChange({ n })}>
                {n}
              </button>
            ))}
          </div>
          <div className={styles.ends}>
            <span>{`0 · ${q.minLabel || 'Not at all'}`}</span>
            <span>{`10 · ${q.maxLabel || 'Very'}`}</span>
          </div>
        </>
      ) : null}

      {q.type === 'slider' ? (
        <div className={styles.slider}>
          <p className={styles.value} aria-live="polite">
            <b>{typeof answer?.n === 'number' ? fmt(answer.n) : '–'}</b> {unitWord(q.unit)}
          </p>
          <input
            type="range"
            aria-labelledby={titleId}
            aria-describedby={describedBy}
            min={q.min ?? 0}
            max={q.max ?? 10}
            step={q.step ?? 1}
            value={answer?.n ?? ((q.min ?? 0) + (q.max ?? 10)) / 2}
            onChange={(e) => onChange({ n: Number(e.target.value) })}
          />
          <div className={styles.ends}>
            <span>{`${q.min ?? 0}${q.unit ? ` ${q.unit}` : ''}`}</span>
            <span>{`${q.max ?? 10}${q.unit ? ` ${q.unit}` : ''}`}</span>
          </div>
        </div>
      ) : null}

      {q.type === 'text' ? <DebouncedText value={answer?.text ?? ''} label={q.title} describedBy={describedBy} onChange={(text) => onChange({ text })} /> : null}
      {q.type === 'number' ? (
        <DebouncedText
          value={typeof answer?.n === 'number' ? String(answer.n) : ''}
          label={q.title}
          describedBy={describedBy}
          numeric
          placeholder={q.unit}
          onChange={(v) => {
            const n = Number(v.replace(',', '.'));
            onChange(v.trim() === '' || !Number.isFinite(n) ? {} : { n });
          }}
        />
      ) : null}

      {missing ? (
        <p id={errorId} className={styles.missing}>
          ⚠ {missingText(q)}
        </p>
      ) : null}
    </div>
  );
}

/** One section: its shown questions in order, follow-ups appearing after the matching answer. */
export function SectionInputs({
  doc,
  section,
  answers,
  onAnswer,
  missingId,
}: {
  doc: FormDoc;
  section: FormSection;
  answers: FormAnswers;
  onAnswer: (q: FormQuestion, a: FormAnswer) => void;
  missingId: string | null;
}) {
  return (
    <div className={styles.section}>
      {shownQuestions(doc, section, answers).map((q) => (
        <QuestionInput key={q.id} q={q} answer={answers[q.id]} missing={missingId === q.id} onChange={(a) => onAnswer(q, a)} />
      ))}
    </div>
  );
}
