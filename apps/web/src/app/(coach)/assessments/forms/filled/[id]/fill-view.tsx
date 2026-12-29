'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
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
import { HelpLine } from '@/components/forms/help-line';
import { ArrowRightIcon, CheckIcon, ChevronLeftIcon, DotsIcon } from '@/components/forms/form-icons';
import { failureCode } from '@/lib/action-errors';
import { discardLater, undoDiscard } from '@/lib/pending-discard';
import { completeFilledForm, discardFilledForm, saveFilledAnswer, setFilledProgress } from '../actions';
import styles from './fill.module.css';

type Person = { name: string; initials: string; linked: boolean };
type StepState = 'cur' | 'done' | 'miss' | 'todo';
/** How long after a section change the bottom Mark complete ignores taps (a double tap on Next). */
const SETTLE_MS = 500;

/**
 * Filling a form in himself (board QN9, look: drawing 1798034734-41ec). Tap a step to jump; every tap saves ("Saved").
 * Mark complete is there all along (outlined at the top, the filled main button at the bottom of the last section);
 * empty required questions get "3 left blank — complete anyway?". ‹ Forms (and Back on section 1) asks "Leave this
 * form?": Keep draft (it stays In progress), Discard form (gone, with 5 s of Undo), or Keep filling in. "…" holds
 * Keep draft and Discard form directly. A passed section with a required answer missing shows a red "!".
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
  const currentStep = useRef<HTMLButtonElement>(null);
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  // When the section last changed: the bottom Mark complete sits where Next was, so a double tap on Next must not
  // complete (and lock) the form with the last section unseen.
  const changedAt = useRef(0);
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

  // A long step row scrolls sideways: keep the current step in view. After a section change, focus goes to the new
  // section's title, so a second Enter on Next never lands on the button that replaced it.
  const firstRender = useRef(true);
  useEffect(() => {
    currentStep.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (firstRender.current) firstRender.current = false;
    else {
      changedAt.current = Date.now();
      sectionTitle.current?.focus({ preventScroll: true });
    }
  }, [index]);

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
      {saving > 0 ? null : <CheckIcon size={16} />}
      {saving > 0 ? 'Saving…' : 'Saved'}
    </span>
  );
  const passed = (i: number) => i < progress;
  const done = (i: number) => passed(i) && firstMissing(doc, doc.sections[i]!, answers) === null;
  // Only shown answers count (a Yes changed to No hides "Where?").
  const shown = visibleAnswers(doc, answers);
  // Back on a section already passed, its empty required questions are red.
  const missingIds = new Set(passed(index) ? shownQuestions(doc, section, shown).filter((q) => q.required && !isAnswered(q, shown[q.id])).map((q) => q.id) : []);
  const stepState = (i: number): StepState => (i === index ? 'cur' : done(i) ? 'done' : passed(i) ? 'miss' : 'todo');
  const count = doc.sections.length;
  const completeButton = (fill: boolean) => (
    <button
      key="complete"
      type="button"
      className={fill ? `${styles.pill} ${styles.pillFill}` : styles.pill}
      aria-disabled={completing || undefined}
      aria-busy={completing || undefined}
      onClick={() => {
        if (completing) return;
        if (fill && Date.now() - changedAt.current < SETTLE_MS) return;
        askComplete();
      }}
      data-ph-safe=""
    >
      Mark complete
    </button>
  );

  return (
    <div className={styles.page}>
      <div className={styles.head}>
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
            <ChevronLeftIcon />
            {backLabel}
          </Link>
          {status}
          {completeButton(false)}
          <MoreMenu onKeep={() => void keepDraft()} onDiscard={() => void discard()} />
        </div>
        <h1 className={styles.title}>{name}</h1>
        <p className={styles.person}>
          <span className={styles.avatar} aria-hidden="true">
            {person.initials}
          </span>
          <b>{person.name}</b>
          {person.linked ? null : <span className={styles.notLinked}>Not linked</span>}
          <span className={styles.by}>· Filled by you, in person</span>
        </p>
      </div>
      {error ? <ErrorText code={error} /> : null}
      {failed ? <ErrorText code={failed} /> : null}

      <div className={styles.stepWrap}>
        <ol className={`${styles.steps} ${count > 6 ? styles.stepsMany : count > 4 ? styles.stepsSome : ''}`} aria-label="Sections">
          {doc.sections.map((s, i) => {
            const st = stepState(i);
            const short = sectionShort(s);
            return (
              <li key={s.id} className={styles.step} data-line={i <= index || st === 'done' ? '' : undefined}>
                <button
                  type="button"
                  ref={i === index ? currentStep : undefined}
                  className={styles.stepButton}
                  data-step={st}
                  aria-current={i === index ? 'step' : undefined}
                  aria-label={st === 'done' ? `${short}, done` : st === 'miss' ? `${short}, answer missing` : short}
                  onClick={() => go(i)}
                >
                  <span className={styles.circle} aria-hidden="true">
                    {st === 'done' ? <CheckIcon size={20} /> : st === 'miss' ? '!' : i + 1}
                  </span>
                  <span className={styles.stepName}>{short}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className={styles.prog}>
          <span>{`${index + 1} of ${count}`}</span>
          <b>{`${Math.round(((index + 1) / count) * 100)}%`}</b>
        </p>
      </div>

      <section className={styles.sectionCard} aria-labelledby="fill-section-title" aria-describedby={section.help ? 'fill-section-help' : undefined}>
        <h2 id="fill-section-title" ref={sectionTitle} tabIndex={-1} className={styles.sectionTitle}>
          {section.title}
        </h2>
        <HelpLine kind="section" text={section.help} id="fill-section-help" />
      </section>
      <SectionInputs doc={doc} section={section} answers={shown} missingIds={missingIds} onAnswer={save} />

      <div className={styles.bar}>
        <button type="button" className={`${styles.pill} ${styles.pillSecondary}`} onClick={() => (index > 0 ? go(index - 1) : setLeaving(true))} data-ph-safe="">
          <ChevronLeftIcon />
          Back
        </button>
        {last ? (
          completeButton(true)
        ) : (
          <button key="next" type="button" className={`${styles.pill} ${styles.pillFill}`} onClick={() => go(index + 1)} data-ph-safe="">
            {`Next: ${sectionShort(doc.sections[index + 1]!)}`}
            <ArrowRightIcon />
          </button>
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

/** ‹ Forms while filling in (Luca's feedback): keep the draft for later, discard it, or carry on. */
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

/** "…": Keep draft and Discard form (today's ✕ choices). Closing it = keep filling in. */
function MoreMenu({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  const pick = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  // Up / Down (wrapping), Home and End move between the items.
  const onMenuKey = (e: React.KeyboardEvent<HTMLElement>) => {
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (at + 1) % items.length : e.key === 'ArrowUp' ? (at - 1 + items.length) % items.length : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    items[to]?.focus();
  };
  return (
    <span
      className={styles.moreBox}
      ref={box}
      // Tabbing out of the button and its menu closes the menu. Not focus going nowhere, or to something around the menu:
      // Safari (iPad and Mac) never focuses a tapped button, it focuses the nearest focusable element around it (the
      // page's <main tabindex="-1">) before the click, and closing then took the item away before its click landed.
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (open && to && !box.current?.contains(to) && !to.contains(box.current)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        className={styles.more}
        aria-label="Form options"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-ph-capture-attribute-label="form_more"
      >
        <DotsIcon />
      </button>
      {open ? (
        <span id={menuId} role="menu" aria-label="Form options" className={styles.menu} onKeyDown={onMenuKey}>
          <button type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={pick(onKeep)} data-ph-safe="">
            Keep draft
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className={`${styles.menuItem} ${styles.menuDanger}`} onClick={pick(onDiscard)} data-ph-safe="">
            Discard form
          </button>
        </span>
      ) : null}
    </span>
  );
}
