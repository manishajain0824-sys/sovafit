'use client';

import { useEffect, useRef, useState } from 'react';
import { assistantSwitchWords, draftAverage, mealPlanEnd, mealRange, type IsoDate } from '@caltracker/shared';
import type { SovaMealDraft } from '@/lib/sova/meal';
import { afterAssign, changeWords, isSavedPlan, kcalWords, lowAgain, mealAssign, outLabels, type MealCard, type MealOutcome } from '@/lib/sova/meal-cards';
import { confirmSovaMealPlan } from '@/lib/sova/meal-confirm';
import { whoWords } from '@/lib/sova/workout-cards';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useOnline } from './chat-bits';
import { WarnIcon } from './icons';
import { everyWords } from './meal-draft-card';
import meal from './meal.module.css';
import base from './sova.module.css';
import styles from './workout.module.css';

// The meal plan's Confirm card (drawing meal-v2, screens 5, 8 and 10). Its Confirm button's click handler is the only
// caller of the write (sova-imports.test.ts): no form, no key handler, and never a chat "yes". A second press while it
// works does nothing, and a retry reuses the same ids, so nothing is added twice.

const first = (name: string) => name.split(' ')[0] || name;

export function MealConfirmCard({
  card,
  live,
  inert,
  kept,
  stale,
  workspaceId,
  today,
  onSending,
  onDraft,
  onDone,
  onChanged,
  onCancel,
  onPickStart,
}: {
  card: Extract<MealCard, { kind: 'confirm' }>;
  live: boolean;
  /** A question is running: taps wait. */
  inert: boolean;
  /** "Discard this draft?" is below: it keeps its look, without taps. */
  kept: boolean;
  /** Why it is switched off. */
  stale: string;
  workspaceId: string;
  today: IsoDate;
  onSending: (on: boolean) => void;
  onDraft: (draft: SovaMealDraft) => void;
  onDone: (draft: SovaMealDraft) => void;
  /** The clients' plans or notes changed since this card was made: a new card, with these names. */
  onChanged: (draft: SovaMealDraft, names: string[]) => void;
  onCancel: () => void;
  onPickStart: () => void;
}) {
  const { draft, start, weeks, low } = card;
  const { plan, clients } = draft;
  const connected = useOnline();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<MealOutcome | null>(null);
  const [offNames, setOffNames] = useState<string[]>([]);
  const busy = useRef(false);

  const past = (outcome?.kind === 'failed' && outcome.why === 'past_day') || start < today;
  const shown = live || kept;
  const nobody = clients.length === 0;
  const ready = connected && !sending && !nobody && outcome?.kind !== 'changed';

  async function onConfirm() {
    if (busy.current || !live || inert || !ready) return;
    busy.current = true;
    setSending(true);
    onSending(true);
    const result = await confirmSovaMealPlan(createBrowserSupabase(), workspaceId, mealAssign(draft, workspaceId, start, weeks));
    const next = afterAssign(draft, result);
    busy.current = false;
    setSending(false);
    onSending(false);
    setOutcome(result);
    const names = result.kind === 'off' || result.kind === 'changed' ? clients.filter((c) => result.clientIds.includes(c.id)).map((c) => first(c.name)) : [];
    if (result.kind === 'off') setOffNames(names);
    if (result.kind === 'assigned') onDone(next);
    else if (result.kind === 'changed') onChanged(draft, names);
    else onDraft(next);
  }

  const who = nobody ? '' : whoWords(clients);
  const one = clients.length === 1 ? clients[0]! : null;
  const labels = outLabels(draft);
  const words = clients.map((c) => ({ c, ...changeWords(c, draft.info.find((i) => i.clientId === c.id), start, weeks, today) }));
  const problem =
    outcome?.kind === 'unknown'
      ? 'No answer, so it may or may not have gone through. Try again: it won’t be added twice.'
      : past
        ? 'The start has passed. Pick another day.'
        : outcome?.kind === 'failed'
          ? isSavedPlan(draft)
            ? `Saved to your meal plans, but not assigned. ${one ? `${who}’s plan is` : 'Their plans are'} unchanged.`
            : 'Couldn’t save or assign. Nothing changed.'
          : null;

  const box = useRef<HTMLFieldSetElement>(null);
  const message = `${problem ?? ''}|${offNames.length}|${connected}`;
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, message]);

  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${shown ? '' : styles.off}`} disabled={!live || inert} aria-label="Assign a meal plan">
      <p className={base.lab}>Assign a meal plan</p>
      {nobody ? null : (
        <div className={base.row}>
          <span className={base.grow}>
            <b>To {clients.map((c) => c.name).join(', ')}</b>
            <small>
              {mealRange(start, mealPlanEnd(start, weeks))} · repeats {everyWords(plan.cycleWeeks)}
            </small>
          </span>
        </div>
      )}
      {shown && !nobody ? (
        <>
          {labels.length || plan.note ? (
            <p className={base.fine}>
              {labels.length ? `Leaves out: ${labels.join(', ')}` : ''}
              {labels.length && plan.note ? ' · ' : ''}
              {plan.note ? `Note ${one ? `${who} sees` : 'your clients see'}: ${plan.note}` : ''}
            </p>
          ) : null}
          <div className={meal.was}>
            <div>
              <small>Now</small>
              {one ? words[0]!.now.title : 'Their own plans'}
              <span>{one ? words[0]!.now.sub : 'See below'}</span>
            </div>
            <div>
              <small>New</small>
              {plan.name}
              <span>about {kcalWords(draftAverage(plan).kcal)} kcal</span>
            </div>
          </div>
          {words.map(({ c, now, warn, after }) =>
            warn ? (
              <p key={c.id} className={base.warn}>
                <WarnIcon />
                <span>
                  {one ? '' : `${c.name}: `}
                  {warn}
                </span>
              </p>
            ) : (
              <p key={c.id} className={base.fine}>
                {one ? '' : `${c.name}: now ${now.title === 'No meal plan' ? 'no meal plan' : `“${now.title}”, ${now.sub}`}. `}
                {after}
              </p>
            ),
          )}
          {low ? (
            <p className={base.warn}>
              <WarnIcon />
              {lowAgain(draft, low)}
            </p>
          ) : null}
          {draft.tainted ? (
            <p className={base.warn}>
              <WarnIcon />
              Suggested after reading client messages: check it
            </p>
          ) : null}
        </>
      ) : null}
      {offNames.map((n) => (
        <p key={n} className={base.warn}>
          <WarnIcon />
          <span>
            {assistantSwitchWords.answer(n)} {nobody ? 'Nothing was saved or assigned.' : `Nothing was assigned yet. ${n} is taken off this card.`}
          </span>
        </p>
      ))}
      {problem && !nobody ? (
        <p className={styles.err} role="status">
          <WarnIcon />
          {problem}
        </p>
      ) : null}
      {live && !connected ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          You’re offline. Confirm works when you’re back.
        </p>
      ) : null}
      {shown ? null : <p className={base.fine}>{stale}</p>}
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} disabled={sending} onClick={onCancel}>
          Cancel
        </button>
        {past && !nobody ? (
          <button type="button" className={`${base.btn} ${base.pri}`} onClick={onPickStart}>
            Pick a start
          </button>
        ) : (
          <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
            {sending ? 'Assigning…' : problem ? 'Try again' : 'Confirm'}
          </button>
        )}
      </div>
      {shown ? (
        <p className={base.fine} role="status">
          {sending ? 'One moment. The button can’t be pressed twice.' : problem ? '' : `${isSavedPlan(draft) ? 'Already in your meal plans.' : 'Also saved to your meal plans.'} Nothing changes until you press Confirm.`}
        </p>
      ) : null}
    </fieldset>
  );
}
