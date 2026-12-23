'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  firstMissing,
  formAnswered,
  isAnswered,
  sectionShort,
  shownQuestions,
  visibleAnswers,
  type ErrorCode,
  type FormAnswer,
  type FormAnswers,
  type FormDoc,
  type FormQuestion,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { SectionInputs } from '@/components/forms/answer-inputs';
import { CheckIcon } from '@/components/forms/form-icons';
import { failureCode } from '@/lib/action-errors';
import { discardLater, undoDiscard } from '@/lib/pending-discard';
import { completeFilledForm, discardFilledForm, saveFilledAnswer, setFilledProgress } from '../actions';
import styles from './fill.module.css';

type Person = { name: string; initials: string; linked: boolean };

/**
 * Filling a form in himself (board QN9): the same questions and chips as the client's phone, sized for the screen.
 * Tap a section to jump; every tap saves ("Saved"). Mark complete is there all along and becomes the main button on
 * the last section; empty required questions get "3 left blank — complete anyway?". ✕ (or ‹ Back) asks "Leave this
 * form?": Keep draft (it stays In progress), Discard form (gone, with 5 s of Undo), or Keep filling in.
 */
export function FillView({
  formId,
  name,
  doc,
  initialAnswers,
  initialProgress,
  person,
  backHref,
  backLabel,
}: {
  formId: string;
  name: string;
  doc: FormDoc;
  initialAnswers: FormAnswers;
  initialProgress: number;
  person: Person;
  backHref: string;
  backLabel: string;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState(initialAnswers);
  const [index, setIndex] = useState(Math.min(initialProgress, doc.sections.length - 1));
  const [progress, setProgress] = useState(initialProgress);
  const [saving, setSaving] = useState(0);
  const [failed, setFailed] = useState<ErrorCode | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [leaving, setLeaving] = useState(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const section = doc.sections[index]!;
  const last = index === doc.sections.length - 1;

  // Answers not in yet (question id → latest value). One whose save failed stays here and goes again with the next
  // save and on Mark complete; "Not saved" stays until every one is in.
  const unsaved = useRef(new Map<string, FormAnswer>());
  // Saves go out in tap order, one at a time.
  const flush = () =>
    (chain.current = chain.current.then(async () => {
      let code: ErrorCode | null = null;
      for (const [id, a] of [...unsaved.current]) {
        const r = await saveFilledAnswer(formId, id, a).catch((e: unknown) => ({ ok: false as const, code: failureCode(e, 'form_save_failed') }));
        if (!r.ok) code ??= r.code;
        else if (unsaved.current.get(id) === a) unsaved.current.delete(id);
      }
      // This round's results only: an answer tapped during it is not failed, it goes out next round.
      setFailed(code);
    }));
  const save = (q: FormQuestion, a: FormAnswer) => {
    setAnswers((old) => ({ ...old, [q.id]: a }));
    setSaving((n) => n + 1);
    unsaved.current.set(q.id, a);
    void flush().finally(() => setSaving((n) => n - 1));
  };

  const go = (to: number) => {
    if (to > index && to > progress) {
      setProgress(to);
      void setFilledProgress(formId, to);
    }
    setIndex(to);
    window.scrollTo({ top: 0 });
  };

  // Back on a form whose discard is still waiting (Back button, a link): it is kept after all.
  useEffect(() => {
    undoDiscard(formId);
  }, [formId]);

  const keepDraft = async () => {
    await flush();
    // An answer is still not in: stay on the form with "Not saved" and its error.
    if (unsaved.current.size > 0) return;
    router.push(backHref);
  };
  const discard = async () => {
    await chain.current.catch(() => undefined);
    discardLater({ id: formId, href: `/assessments/forms/filled/${formId}`, commit: () => discardFilledForm(formId) });
    router.push(backHref);
  };

  const blanks = () => doc.sections.reduce((n, s) => n + shownQuestions(doc, s, answers).filter((q) => q.required && !isAnswered(q, answers[q.id])).length, 0);

  const complete = async () => {
    setCompleting(true);
    setError(null);
    try {
      await flush();
      // An answer is still not in: "Not saved" and its error stay up; nothing is completed.
      if (unsaved.current.size > 0) {
        setCompleting(false);
        return;
      }
      if (doc.sections.length > progress) void setFilledProgress(formId, doc.sections.length);
      const r = await completeFilledForm(formId);
      if (!r.ok) {
        setError(r.code);
        setCompleting(false);
        return;
      }
      router.push(r.clientId ? `/clients/${r.clientId}/forms/${formId}` : '/assessments/forms?view=filled');
    } catch (e) {
      setError(failureCode(e, 'form_save_failed'));
      setCompleting(false);
    }
  };
  const askComplete = () => {
    const n = blanks();
    if (n > 0) setAsking(n);
    else void complete();
  };

  const status = failed ? (
    <span className={`${styles.saved} ${styles.savedError}`} role="status">
      ⚠ Not saved
    </span>
  ) : (
    <span className={styles.saved} role="status">
      {saving > 0 ? 'Saving…' : 'Saved'}
    </span>
  );
  const done = (i: number) => i < progress && firstMissing(doc, doc.sections[i]!, answers) === null;
  // Only shown answers count (a Yes changed to No hides "Where?").
  const shown = visibleAnswers(doc, answers);

  return (
    <div className={styles.page}>
      <div className={styles.topRow}>
        <Link
          href={backHref}
          className={styles.back}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            setLeaving(true);
          }}
        >
          ‹ {backLabel}
        </Link>
        <button type="button" className={styles.close} aria-label="Close form" onClick={() => setLeaving(true)} data-ph-capture-attribute-label="form_leave">
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className={styles.head}>
        <h1 className={styles.title}>{name}</h1>
        <span className={styles.headActions}>
          {status}
          <Button variant={last ? 'primary' : 'secondary'} size="compact" onClick={askComplete} pending={completing} phSafe>
            Mark complete
          </Button>
        </span>
      </div>
      <p className={styles.person}>
        <span className={styles.avatar} aria-hidden="true">
          {person.initials}
        </span>
        <b>{person.name}</b>
        {person.linked ? null : <span className={styles.notLinked}>Not linked</span>}
        <span className={styles.by}>· filled by you, in person</span>
      </p>
      {error ? <ErrorText code={error} /> : null}
      {failed ? <ErrorText code={failed} /> : null}

      <div className={styles.steps} aria-hidden="true">
        {doc.sections.map((s, i) => (
          <i key={s.id} data-on={i <= index ? '' : undefined} />
        ))}
      </div>
      <ul className={styles.chips} aria-label="Sections">
        {doc.sections.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={styles.chip} aria-current={i === index} onClick={() => go(i)}>
              {done(i) ? (
                <span className={styles.tick}>
                  <CheckIcon size={11} />
                </span>
              ) : null}
              {sectionShort(s)}
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.stepText}>{`Section ${index + 1} of ${doc.sections.length}`}</p>
      <h2 className={styles.sectionTitle}>{section.title}</h2>
      <SectionInputs doc={doc} section={section} answers={shown} missingId={null} onAnswer={save} />

      <div className={styles.bar}>
        {index > 0 ? (
          <Button variant="secondary" onClick={() => go(index - 1)} phSafe>
            ‹ {sectionShort(doc.sections[index - 1]!)}
          </Button>
        ) : (
          <span />
        )}
        {last ? null : (
          <Button variant="primary" onClick={() => go(index + 1)} phSafe>
            Next: {sectionShort(doc.sections[index + 1]!)} ›
          </Button>
        )}
      </div>

      {leaving ? (
        <LeaveDialog
          {...formAnswered(doc, shown)}
          onClose={() => setLeaving(false)}
          onKeep={() => void keepDraft()}
          onDiscard={() => void discard()}
        />
      ) : null}
      {asking !== null ? (
        <BlankDialog
          count={asking}
          onClose={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void complete();
          }}
        />
      ) : null}
    </div>
  );
}

function BlankDialog({ count, onConfirm, onClose }: { count: number; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="form-blanks"
      title={`${count} left blank — complete anyway?`}
      role="alertdialog"
      describedBy="form-blanks-text"
      onClose={onClose}
      stackFooterOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Keep filling in
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              void ref.current?.close().then(onConfirm);
            }}
            phSafe
          >
            Complete anyway
          </Button>
        </>
      }
    >
      <p id="form-blanks-text" style={{ margin: 0 }}>
        {count === 1 ? 'A required question has no answer.' : `${count} required questions have no answer.`} Once complete, the form is locked.
      </p>
    </AdaptiveDialog>
  );
}

/** ✕ while filling in (Luca's feedback): keep the draft for later, discard it, or carry on. */
function LeaveDialog({ answered, total, onKeep, onDiscard, onClose }: { answered: number; total: number; onKeep: () => void; onDiscard: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="form-leave"
      title="Leave this form?"
      role="alertdialog"
      describedBy="form-leave-text"
      onClose={onClose}
      stackFooterOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Keep filling in
          </Button>
          <Button variant="danger" onClick={() => void ref.current?.close().then(onDiscard)} phSafe>
            Discard form
          </Button>
          <Button variant="primary" onClick={() => void ref.current?.close().then(onKeep)} phSafe>
            Keep draft
          </Button>
        </>
      }
    >
      <p id="form-leave-text" style={{ margin: 0 }}>
        {`You've answered ${answered} of ${total} ${total === 1 ? 'question' : 'questions'}.`} Keep the draft to finish it later, or discard it
        and nothing is saved.
      </p>
    </AdaptiveDialog>
  );
}
