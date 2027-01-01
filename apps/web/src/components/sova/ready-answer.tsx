'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { ASSISTANT_FEEDBACK_REASONS, localAnswerWords as W, type AssistantFeedbackKind, type AssistantFeedbackReason, type LocalStep } from '@caltracker/shared';
import type { SovaFeedback } from '@/lib/sova/feedback';
import type { SovaAnswer } from '@/lib/sova/loop';
import { ChevronIcon, EyeIcon, ThumbDownIcon, ThumbUpIcon } from './icons';
import { Row, Tiles, WhatICanDo } from './reply-blocks';
import styles from './sova.module.css';

// Ready answers and thumbs (drawing free-v1, all 8 screens; words in packages/shared localAnswerWords). A ready answer
// is drawn by our code from our own reads: no AI is used and no question is counted.

export type SendFeedback = (f: SovaFeedback) => Promise<boolean>;
/** May this question be offered to share with Sovafit? */
export type CanShare = (question: string) => Promise<boolean>;

/**
 * Thumbs under an answer. Up is sent at once; down opens "What was wrong?", where Skip keeps only the thumb and Send
 * adds the reason and, if ticked, the question. `onAskInstead`: shown only while questions are left.
 */
export function Feedback({ kind, question, send, canShare, onAskInstead }: { kind: AssistantFeedbackKind; question: string; send: SendFeedback; canShare: CanShare; onAskInstead?: (() => void) | undefined }) {
  const [thumb, setThumb] = useState<'up' | 'down' | null>(null);
  const [state, setState] = useState<'idle' | 'asking' | 'sending' | 'sent'>('idle');
  const [reason, setReason] = useState<AssistantFeedbackReason | null>(null);
  const [share, setShare] = useState(false);
  /** Only after a yes: a question about a client who switched Sova off is never offered to share. */
  const [sharable, setSharable] = useState(false);
  const w = W.feedback;

  async function go(f: SovaFeedback) {
    setState('sending');
    const ok = await send(f);
    // Not sent (offline, too many): the thumbs come back, nothing else is said.
    if (ok) setState('sent');
    else {
      setThumb(null);
      setState('idle');
    }
  }
  const up = () => {
    setThumb('up');
    void go({ kind, thumb: 'up' });
  };
  const down = () => {
    setThumb('down');
    setState('asking');
    setShare(false);
    setSharable(false);
    void canShare(question).then(setSharable, () => undefined);
  };
  const locked = state === 'sending' || state === 'sent';

  return (
    <>
      <div className={styles.fb}>
        <button type="button" className={`${styles.th} ${thumb === 'up' ? styles.thOn : ''}`} aria-label={W.helpful} aria-pressed={thumb === 'up'} disabled={locked || state === 'asking'} onClick={up}>
          <ThumbUpIcon />
        </button>
        <button type="button" className={`${styles.th} ${thumb === 'down' ? styles.thOn : ''}`} aria-label={W.notHelpful} aria-pressed={thumb === 'down'} disabled={locked || state === 'asking'} onClick={down}>
          <ThumbDownIcon />
        </button>
        {onAskInstead ? (
          <button type="button" className={`${styles.link} ${styles.askInstead}`} onClick={onAskInstead}>
            {W.askInstead}
          </button>
        ) : null}
      </div>
      {state === 'asking' ? (
        <fieldset className={styles.box}>
          <legend>{w.title}</legend>
          <div className={styles.wrap}>
            {ASSISTANT_FEEDBACK_REASONS.map((r) => (
              <button key={r} type="button" className={`${styles.reason} ${reason === r ? styles.reasonOn : ''}`} aria-pressed={reason === r} onClick={() => setReason(reason === r ? null : r)}>
                {w.reasons[r]}
              </button>
            ))}
          </div>
          {sharable ? (
            <label className={styles.tick}>
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
              {w.share}
            </label>
          ) : null}
          <p className={styles.muted}>{sharable ? w.notice : w.noticeNoShare}</p>
          <div className={styles.btns}>
            <button type="button" className={`${styles.btn} ${styles.sec}`} onClick={() => void go({ kind, thumb: 'down' })}>
              {w.skip}
            </button>
            <button type="button" className={`${styles.btn} ${styles.pri}`} onClick={() => void go({ kind, thumb: 'down', reason, question: share ? question : null })}>
              {w.send}
            </button>
          </div>
        </fieldset>
      ) : null}
      {state === 'sent' ? <p className={styles.muted}>{w.thanks}</p> : null}
    </>
  );
}

const Step = ({ step }: { step: LocalStep }) => (
  <>
    {step.map((part, i) => (typeof part === 'string' ? <Fragment key={i}>{part}</Fragment> : <b key={i}>{part.b}</b>))}
  </>
);

/** A pick row: the checked client id goes back, never the name. */
function PickRow({ name, line, onPick }: { name: string; line: string; onPick: () => void }) {
  return (
    <button type="button" className={`${styles.row} ${styles.rowBtn}`} onClick={onPick}>
      <span className={styles.grow}>
        <b>{name}</b>
        <small>{line}</small>
      </span>
      <span className={styles.chev}>
        <ChevronIcon />
      </span>
    </button>
  );
}

/**
 * What a ready answer says, in the drawing's order: tag, sentence or steps, tiles, rows, who was left out, what Sova
 * read, thumbs. `asked`: the coach pressed "Ask Sova instead" (the AI's answer follows it).
 */
export function ReadyAnswer({
  answer,
  asked,
  send,
  canShare,
  onLeave,
  onAsk,
  onPick,
  onAskInstead,
}: {
  answer: SovaAnswer;
  asked: boolean;
  send: SendFeedback;
  canShare: CanShare;
  onLeave: () => void;
  onAsk: (question: string) => void;
  onPick: (clientId: string, name: string) => void;
  onAskInstead?: (() => void) | undefined;
}) {
  const r = answer.ready!;
  return (
    <>
      <p className={styles.tag}>{W.tag}</p>
      {r.line ? <p>{r.line}</p> : null}
      {r.steps ? (
        <ol className={styles.steps}>
          {r.steps.map((s, i) => (
            <li key={i}>
              <Step step={s} />
            </li>
          ))}
        </ol>
      ) : null}
      {answer.views.map((v, i) => {
        switch (v.kind) {
          case 'clients':
            return v.rows.map((row) => <Row key={row.clientId} href={row.href} title={row.name} sub={row.line} onClick={onLeave} />);
          case 'week':
            return (
              <Fragment key={i}>
                <Tiles tiles={v.tiles} className={styles.readyTiles} />
                <Row href={v.href} title={v.name} sub={W.openPage} onClick={onLeave} />
              </Fragment>
            );
          case 'link':
            return <Row key={i} href={v.href} title={v.title} sub={v.sub} onClick={onLeave} />;
          case 'can':
            return <WhatICanDo key={i} onAsk={onAsk} />;
          default:
            return null;
        }
      })}
      {r.picks?.map((p) => <PickRow key={p.clientId} name={p.name} line={p.line} onPick={() => onPick(p.clientId, p.name)} />)}
      {r.search ? (
        <Link href={r.search} className={`${styles.link} ${styles.search}`} onClick={onLeave}>
          {W.searchClients}
        </Link>
      ) : null}
      {answer.notIncluded ? <p className={styles.muted}>{W.notIncluded(answer.notIncluded)}</p> : null}
      {r.readLabel ? (
        <p className={styles.read}>
          <EyeIcon />
          {r.readLabel}
        </p>
      ) : null}
      {r.rate ? <Feedback kind={r.kind} question={r.question} send={send} canShare={canShare} onAskInstead={asked ? undefined : onAskInstead} /> : null}
      {asked ? <p className={styles.muted}>{W.askedInstead}</p> : null}
    </>
  );
}
