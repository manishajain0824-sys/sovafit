'use client';

import { useEffect, useRef, useState } from 'react';
import { assistantSwitchWords, type IsoDate } from '@caltracker/shared';
import { endView, type MealCard } from '@/lib/sova/meal-cards';
import { endSovaMealPlan, type EndOutcome } from '@/lib/sova/meal-confirm';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useOnline } from './chat-bits';
import { WarnIcon } from './icons';
import meal from './meal.module.css';
import base from './sova.module.css';
import styles from './workout.module.css';

// Ending one client's meal plan (drawing meal-v2, screens 7 and 10). Like the other Confirm cards, its button's click
// handler is the only caller of the write. The plan stays in the library; only this client's run of it ends.

const first = (name: string) => name.split(' ')[0] || name;

export function MealEndCard({
  card,
  live,
  inert,
  stale,
  workspaceId,
  today,
  onSending,
  onDone,
  onCancel,
}: {
  card: Extract<MealCard, { kind: 'end' }>;
  live: boolean;
  inert: boolean;
  stale: string;
  workspaceId: string;
  today: IsoDate;
  onSending: (on: boolean) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const view = endView(card.client, card.runs, today);
  const connected = useOnline();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<EndOutcome | null>(null);
  const busy = useRef(false);
  const ready = connected && !sending && outcome !== 'off';

  async function onConfirm() {
    if (busy.current || !live || inert || !ready || !view) return;
    busy.current = true;
    setSending(true);
    onSending(true);
    const result = await endSovaMealPlan(createBrowserSupabase(), workspaceId, { clientId: card.client.id, assignmentId: view.run.assignmentId, lastDay: view.lastDay });
    busy.current = false;
    setSending(false);
    onSending(false);
    setOutcome(result);
    if (result === 'ended') onDone();
  }

  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, outcome, connected]);

  if (!view) return null;
  const problem =
    outcome === 'failed'
      ? `Couldn’t end the plan. It is still ${view.started ? 'running' : 'planned'}.`
      : outcome === 'unknown'
        ? 'No answer, so it may or may not have ended. Try again: that changes nothing if it has.'
        : null;
  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label="End a meal plan">
      <p className={base.lab}>End a meal plan</p>
      <div className={base.row}>
        <span className={base.grow}>
          <b>{view.run.name}</b>
          <small>{view.sub}</small>
        </span>
      </div>
      {live ? (
        <>
          <div className={meal.was}>
            <div>
              <small>Now</small>
              {view.now}
            </div>
            <div>
              <small>New</small>
              {view.next}
            </div>
          </div>
          <p className={meal.tint}>{view.words}</p>
        </>
      ) : (
        <p className={base.fine}>{stale}</p>
      )}
      {outcome === 'off' ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          <span>{assistantSwitchWords.answer(first(card.client.name))} Nothing was ended.</span>
        </p>
      ) : null}
      {problem ? (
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
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} disabled={sending} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
          {sending ? 'Ending…' : problem ? 'Try again' : 'Confirm'}
        </button>
      </div>
      {live ? <p className={base.fine}>The plan stays in your library. Sova never deletes.</p> : null}
    </fieldset>
  );
}
