'use client';

import { useState, type RefObject } from 'react';
import { ASSISTANT_LIMITS, NOTES_MAX_CHARS, type UnitsLike } from '@caltracker/shared';
import { plural } from '@/lib/sova/paste';
import { UpIcon, WarnIcon } from './icons';
import base from './sova.module.css';
import styles from './paste.module.css';
import workout from './workout.module.css';

// The write box as "Workout notes" (drawing paste-notes-v2): line breaks stay, and nothing is ever cut off.

const n = (x: number) => x.toLocaleString('en-US');
export const overNotes = (text: string) => Math.max(0, text.length - NOTES_MAX_CHARS);
export const overQuestion = (text: string) => Math.max(0, text.trim().length - ASSISTANT_LIMITS.maxQuestionChars);

/** Why Send is off: too long, and by how much. */
export function TooLong({ over, notes }: { over: number; notes: boolean }) {
  if (over === 0) return null;
  return (
    <p className={workout.err} role="status">
      <WarnIcon />
      <span>
        {n(over)} {over === 1 ? 'character' : 'characters'} too many{notes ? '' : ' for a question'}. Nothing was cut off. {notes ? 'Take some out, or paste one week at a time.' : 'Take some out.'}
      </span>
    </p>
  );
}

export function NotesBox({ value, onChange, onQuestion, waiting, input, units, describedBy }: { value: string; onChange: (v: string) => void; onQuestion: (() => void) | null; waiting: boolean; input: RefObject<HTMLTextAreaElement | null>; units: UnitsLike; describedBy?: string | undefined }) {
  const over = overNotes(value);
  const unit = typeof units === 'string' ? units : units.weight;
  return (
    <div className={styles.box}>
      <div className={styles.boxHead}>
        <span>Workout notes</span>
        {onQuestion ? (
          <button type="button" className={`${base.link} ${workout.text}`} onClick={onQuestion}>
            Ask a question instead
          </button>
        ) : null}
      </div>
      <textarea ref={input} value={value} rows={4} aria-label="Workout notes" aria-describedby={describedBy} placeholder={`Bench 4x8 @ ${unit === 'lb' ? '135lb' : '60kg'}`} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      <div className={styles.boxFoot}>
        <span className={`${styles.count} ${over ? styles.bad : ''}`}>
          {n(value.length)} of {n(NOTES_MAX_CHARS)}
        </span>
        <button type="submit" className={`${base.go} ${styles.goOff}`} aria-label="Send notes" disabled={waiting || over > 0 || value.trim() === ''}>
          <UpIcon />
        </button>
      </div>
    </div>
  );
}

/** The coach's own bubble: the notes stay readable here, whatever happens to the cards. */
export function NotesBubble({ text, lines }: { text: string; lines: number }) {
  const [shown, setShown] = useState(false);
  return (
    <button type="button" className={`${base.me} ${styles.notes}`} aria-expanded={shown} onClick={() => setShown((x) => !x)}>
      Pasted notes
      {shown ? <span>{text}</span> : null}
      <small>
        {plural(lines, 'line')} · {shown ? 'Hide' : 'Show'}
      </small>
    </button>
  );
}
