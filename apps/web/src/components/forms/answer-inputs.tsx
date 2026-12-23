'use client';

import { Fragment, useEffect, useId, useState } from 'react';
import {
  FORM_TEXT_ANSWER_MAX,
  OTHER_CHOICE,
  shownQuestions,
  toggleChoice,
  type FormAnswer,
  type FormAnswers,
  type FormDoc,
  type FormQuestion,
  type FormSection,
} from '@caltracker/shared';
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
  unit,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  /** The help line's id (and the missing note's), read out after the label. */
  describedBy?: string | undefined;
  numeric?: boolean;
  autoFocus?: boolean;
  placeholder?: string | undefined;
  /** Shown right after what is typed ("72 kg"). */
  unit?: string | undefined;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text), 600);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  const input = (
    <input
      className={numeric ? `${styles.text} ${styles.number}` : styles.text}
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
  if (!unit) return input;
  return (
    <div className={styles.withUnit}>
      {input}
      {/* The typed text again, unseen, so the unit sits right after it. Left out once the box would have to scroll. */}
      {text !== '' && text.length + unit.length <= UNIT_FITS ? (
        <span className={styles.unit} data-unit="" aria-hidden="true">
          <span className={styles.ghost}>{text}</span>
          {/* One piece of text: a space on its own is dropped in a flex row. */}
          {` ${unit}`}
        </span>
      ) : null}
    </div>
  );
}

/** How many characters of number and unit fit the 160 px number box. */
const UNIT_FITS = 11;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

/** The answer pills, in two near-equal rows on iPad when there are 6 or more (7 = 4 + 3); phone and desktop wrap freely. */
function rowBreak(count: number, labels: readonly string[]): number | null {
  // Short labels (a 1 to 7 pick) all fit on one row, so they are not split.
  if (labels.every((l) => l.length <= 3)) return null;
  return count >= 6 ? Math.ceil(count / 2) : null;
}

/** The line under a pick-several question's bar (drawing v9, 1798041360-870b). It replaces the old "Pick any". */
export const PICK_SEVERAL = 'You can choose multiple.';

/**
 * The grey italic line under the question bar: the coach's help line, then "You can choose multiple." on the same line for
 * a pick-several question. Empty for a pick-one question without a help line, so there is no line or gap.
 */
function helpLine(q: FormQuestion): string {
  const coach = q.help?.trim() ?? '';
  return [coach, q.type === 'multi' ? PICK_SEVERAL : ''].filter(Boolean).join(' ');
}

/**
 * One question, answerable (drawing 1798034734-41ec): a question bar with a curved accent line, then the pills or box.
 * An empty required question on a section already passed turns red with "Required". Every change goes up at once.
 */
export function QuestionInput({ q, answer, onChange, missing }: { q: FormQuestion; answer: FormAnswer | undefined; onChange: (a: FormAnswer) => void; missing: boolean }) {
  const titleId = useId();
  const choices = answer?.choices ?? [];
  const errorId = `${titleId}-e`;
  const helpId = `${titleId}-h`;
  const help = helpLine(q);
  const describedBy = [help ? helpId : null, missing ? errorId : null].filter(Boolean).join(' ') || undefined;
  const group = { role: q.type === 'multi' ? 'group' : 'radiogroup', 'aria-labelledby': titleId, 'aria-describedby': describedBy } as const;
  const options = [...(q.options ?? []), ...(q.other ? [{ id: OTHER_CHOICE, label: 'Other' }] : [])];
  const brk = rowBreak(options.length, options.map((o) => o.label));
  // A pick made only of numbers ("Days a week", 1 to 7) is drawn as the same circles as 0 to 10 on phone.
  const numbers = options.length > 0 && options.every((o) => /^\d{1,2}$/.test(o.label));
  return (
    <div className={styles.question} id={`q-${q.id}`} data-follow-up={q.showIf ? '' : undefined} data-missing={missing ? '' : undefined}>
      <div className={styles.bar}>
        <h3 id={titleId} className={styles.title}>
          {q.title}
          {q.required ? null : <span className={styles.optional}> (optional)</span>}
        </h3>
      </div>
      {help ? (
        <p id={helpId} className={styles.help} data-help="">
          {help}
        </p>
      ) : null}

      {q.type === 'single' || q.type === 'multi' ? (
        <>
          <div className={numbers ? `${styles.pills} ${styles.numbers}` : styles.pills} {...group}>
            {options.map((o, i) => (
              <Fragment key={o.id}>
                {i === brk ? <i className={styles.br} aria-hidden="true" /> : null}
                <button
                  type="button"
                  role={q.type === 'multi' ? 'checkbox' : 'radio'}
                  aria-checked={choices.includes(o.id)}
                  className={styles.pill}
                  onClick={() => onChange(toggleChoice(q, answer, o.id))}
                >
                  {o.label}
                </button>
              </Fragment>
            ))}
          </div>
          {choices.includes(OTHER_CHOICE) ? (
            <DebouncedText value={answer?.other ?? ''} label={`${q.title}: other`} autoFocus placeholder="Type it here" onChange={(other) => onChange({ choices, other })} />
          ) : null}
        </>
      ) : null}

      {q.type === 'yesno' ? (
        <div className={styles.pills} {...group}>
          {([true, false] as const).map((v) => (
            <button key={String(v)} type="button" role="radio" aria-checked={answer?.yes === v} className={styles.pill} onClick={() => onChange({ yes: v })}>
              {v ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      ) : null}

      {q.type === 'rating' ? (
        <>
          <div className={styles.scale} {...group}>
            {Array.from({ length: 11 }, (_, n) => (
              <Fragment key={n}>
                {n === 6 ? <i className={styles.scaleBr} aria-hidden="true" /> : null}
                <button type="button" role="radio" aria-checked={answer?.n === n} className={`${styles.pill} ${styles.box}`} onClick={() => onChange({ n })}>
                  {n}
                </button>
              </Fragment>
            ))}
          </div>
          {q.minLabel || q.maxLabel ? (
            <div className={styles.ends}>
              <span>{q.minLabel}</span>
              <span>{q.maxLabel}</span>
            </div>
          ) : null}
        </>
      ) : null}

      {q.type === 'slider' ? <SliderInput q={q} answer={answer} titleId={titleId} describedBy={describedBy} onChange={onChange} /> : null}

      {q.type === 'text' ? <DebouncedText value={answer?.text ?? ''} label={q.title} describedBy={describedBy} placeholder="Type your answer" onChange={(text) => onChange({ text })} /> : null}
      {q.type === 'number' ? (
        <DebouncedText
          value={typeof answer?.n === 'number' ? String(answer.n) : ''}
          label={q.title}
          describedBy={describedBy}
          numeric
          placeholder={q.unit}
          unit={q.unit}
          onChange={(v) => {
            const n = Number(v.replace(',', '.'));
            onChange(v.trim() === '' || !Number.isFinite(n) ? {} : { n });
          }}
        />
      ) : null}

      {missing ? (
        <p id={errorId} className={styles.missing}>
          Required
        </p>
      ) : null}
    </div>
  );
}

/** Half of the 44 px touch area around the slider's circle. */
const THUMB_REACH = 22;
/** The slider circle's width (answer.module.css). */
const THUMB = 24;

/**
 * Slider: the track fills up to the thumb; the value sits at the right ("7.5 h"). Until it is answered the line and the
 * circle are only outlined, with "–" at the right (drawing 1798050007-5225).
 */
function SliderInput({
  q,
  answer,
  titleId,
  describedBy,
  onChange,
}: {
  q: FormQuestion;
  answer: FormAnswer | undefined;
  titleId: string;
  describedBy: string | undefined;
  onChange: (a: FormAnswer) => void;
}) {
  const min = q.min ?? 0;
  const max = q.max ?? 10;
  const value = answer?.n ?? (min + max) / 2;
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const answered = typeof answer?.n === 'number';
  const shown = answered ? `${fmt(value)}${q.unit ? ` ${q.unit}` : ''}` : '–';
  return (
    <div className={answered ? styles.slider : `${styles.slider} ${styles.unanswered}`}>
      <input
        type="range"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        min={min}
        max={max}
        step={q.step ?? 1}
        value={value}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        aria-valuetext={answered ? shown : 'Not answered'}
        onChange={(e) => onChange({ n: Number(e.target.value) })}
        // The circle already sits on the middle value, so picking that value changes nothing and sends no change event.
        onPointerUp={(e) => {
          if (answered) return;
          const box = e.currentTarget.getBoundingClientRect();
          // The browser's own value: it rounds the middle to a step. The circle's center runs from 12 px in to 12 px before the end.
          const n = Number(e.currentTarget.value);
          const center = box.left + THUMB / 2 + (max > min ? (n - min) / (max - min) : 0) * (box.width - THUMB);
          if (Math.abs(e.clientX - center) <= THUMB_REACH) onChange({ n });
        }}
        onKeyDown={(e) => {
          if (answered || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          onChange({ n: Number(e.currentTarget.value) });
        }}
      />
      <span className={styles.value} aria-live="polite">
        {shown}
      </span>
    </div>
  );
}

/** One section: its shown questions in order, follow-ups appearing after the matching answer. */
export function SectionInputs({
  doc,
  section,
  answers,
  onAnswer,
  missingIds,
}: {
  doc: FormDoc;
  section: FormSection;
  answers: FormAnswers;
  onAnswer: (q: FormQuestion, a: FormAnswer) => void;
  /** Empty required questions to show in red (a section already passed). */
  missingIds: ReadonlySet<string>;
}) {
  return (
    <div className={styles.section}>
      {shownQuestions(doc, section, answers).map((q) => (
        <QuestionInput key={q.id} q={q} answer={answers[q.id]} missing={missingIds.has(q.id)} onChange={(a) => onAnswer(q, a)} />
      ))}
    </div>
  );
}
