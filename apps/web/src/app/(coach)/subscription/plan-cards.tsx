'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AdaptiveDialog, Button, Card, Chip, type AdaptiveDialogHandle } from '@/components/ui';
import billingStyles from '@/components/billing/billing.module.css';
import { cancelPlan, checkPlan } from './actions';
import type { CancelPlanOutcome, CheckPlanOutcome } from './actions';
import type { Message, PlanView, Question } from './plan-view';
import { Facts } from './facts';
import { Icon } from './line-icon';
import { PlanWords } from './plan-words';
import { WORDS } from './words';
import styles from './subscription.module.css';

/** What we know about a cancellation: a tint, an icon and words (never colour alone). */
function PlanMessage({ message }: { message: Message }) {
  return (
    <div className={styles.message} data-tone={message.tone} data-ph-safe="">
      <Icon name={message.tone} />
      <p><PlanWords text={message.text} /></p>
    </div>
  );
}

/**
 * The plan card, the old plan's card, and the one question behind "Cancel plan" and "Stop the payments". One press asks
 * Razorpay to end one subscription; what the page then says comes from the database, read again, never from the press.
 */
export function PlanCards({ view, summary = null, onCancel = cancelPlan, onCheck = checkPlan }: {
  view: PlanView;
  /** Said instead of the plan's name and rows (a comped account). */
  summary?: string | null;
  onCancel?: typeof cancelPlan;
  onCheck?: typeof checkPlan;
}) {
  const router = useRouter();
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [justStopped, setJustStopped] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const lock = useRef(false);
  const answered = useRef(false);
  const top = useRef<HTMLHeadingElement>(null);
  const pointsId = useId();

  // The button that had focus is gone once the page has the new state: keep a keyboard or screen reader user at the plan.
  useEffect(() => {
    if (!answered.current) return;
    answered.current = false;
    if (document.activeElement === null || document.activeElement === document.body) top.current?.focus();
  }, [view]);

  async function confirm(kind: Question['kind']) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setProblem(null);
    const lost = () => ({ state: 'unknown' as const });
    let { state }: { state: CancelPlanOutcome['state'] | CheckPlanOutcome['state'] } = await onCancel().catch(lost);
    // A lost answer proves nothing: read the plan again. Pressing again is safe, the server finds the request it already saved.
    if (state === 'unknown') ({ state } = await onCheck().catch(lost));
    lock.current = false;
    setBusy(false);
    if (state === 'failed' || state === 'nothing' || state === 'unknown') {
      const words = kind === 'cancel' ? { failed: WORDS.cancelFailed, nothing: WORDS.cancelNothing, unknown: WORDS.cancelUnknown }
        : { failed: WORDS.stopFailed, nothing: WORDS.stopNothing, unknown: WORDS.stopUnknown };
      setProblem(words[state]);
      return;
    }
    answered.current = true;
    setJustStopped(kind === 'stop' && state === 'stopped');
    await dialog.current?.close();
    startRefresh(() => router.refresh());
  }

  const stoppedNow = justStopped ? view.stopped : null;
  const facts = view.facts.filter((f) => !stoppedNow?.fact || f.label !== stoppedNow.fact);
  const button = view.question ? (
    <div className={styles.actions}>
      <Button variant="secondary" pending={refreshing} phSafe onClick={() => {
        setProblem(null);
        setJustStopped(false);
        setQuestion(view.question);
      }}>
        {view.question.kind === 'cancel' ? WORDS.cancelPlan : WORDS.stopPayments}
      </Button>
    </div>
  ) : null;
  const message = view.message ?? (stoppedNow?.title === null ? stoppedNow.message : null);
  const old = view.oldPlan ?? (stoppedNow?.title ? { title: stoppedNow.title, text: null, message: stoppedNow.message } : null);

  return (
    <>
      <Card className={styles.hero} data-testid="plan-card">
        {summary === null ? (
          <>
            <div className={styles.heroHead}>
              <h2 ref={top} tabIndex={-1} className={styles.heroTitle}>{view.title}</h2>
              {view.chip ? <Chip tone={view.chip.tone}>{view.chip.label}</Chip> : null}
            </div>
            <Facts rows={facts} />
            {view.note ? <p className={styles.planNote}><PlanWords text={view.note} /></p> : null}
            <div role="status" className={styles.live}>{message ? <PlanMessage message={message} /> : null}</div>
            {view.oldPlan ? null : button}
          </>
        ) : (
          <p className={styles.summary} data-ph-safe="">{summary}</p>
        )}
      </Card>

      {old ? (
        <Card className={`${billingStyles.section} ${styles.card}`} data-testid="old-plan-card">
          <h2 className={billingStyles.sectionTitle}>{old.title}</h2>
          {/* The message says the same and more, so it takes the place of the grey sentence. */}
          {old.message ? null : <p className={styles.words}>{old.text}</p>}
          <div role="status" className={styles.live}>{old.message ? <PlanMessage message={old.message} /> : null}</div>
          {view.oldPlan ? button : null}
        </Card>
      ) : null}

      {question ? (
        <AdaptiveDialog
          ref={dialog}
          historyId={`${question.kind}-plan`}
          title={question.title}
          role="alertdialog"
          describedBy={pointsId}
          busy={busy}
          stackFooterOnPhone
          className={styles.ask ?? ''}
          titleSafe
          onClose={() => setQuestion(null)}
          footer={
            <>
              <Button variant="secondary" disabled={busy} data-waiting={busy ? '' : undefined} phSafe onClick={() => dialog.current?.requestClose()}>
                {question.kind === 'cancel' ? WORDS.keepPlan : WORDS.notNow}
              </Button>
              <Button variant="danger" pending={busy} data-waiting={busy ? '' : undefined} phSafe onClick={() => void confirm(question.kind)}>
                {question.kind === 'cancel' ? (busy ? WORDS.cancelling : WORDS.cancelPlan) : busy ? WORDS.stopping : WORDS.stopPayments}
              </Button>
            </>
          }
        >
          <div role="status" className={styles.live}>{problem ? <p className={styles.problem} data-ph-safe=""><PlanWords text={problem} /></p> : null}</div>
          <ul id={pointsId} className={styles.points}>
            {question.points.map((p) => (
              <li key={p.text} data-alert={p.alert ? '' : undefined}>
                {p.alert ? <span className={styles.bang} aria-hidden="true">!</span> : <Icon name="point" size={18} />}
                <span><PlanWords text={p.text} /></span>
              </li>
            ))}
          </ul>
          {question.note ? <p className={styles.planNote}><PlanWords text={question.note} /></p> : null}
        </AdaptiveDialog>
      ) : null}
    </>
  );
}
