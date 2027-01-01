'use client';

import { useEffect, useRef, useState } from 'react';
import { assistantSwitchWords, type SettingsCard } from '@caltracker/shared';
import { confirmSovaSettings, type SettingsOutcome } from '@/lib/sova/settings-confirm';
import type { SovaClient } from '@/lib/sova/tools';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useOnline } from './chat-bits';
import { WarnIcon } from './icons';
import meal from './meal.module.css';
import own from './settings.module.css';
import base from './sova.module.css';
import styles from './workout.module.css';

// One change to one client's nutrition (drawing settings-v2, screens 1 to 3 and 5 to 8). Like the other Confirm cards,
// its button's click handler is the only caller of the write. A risky change keeps the button off until the coach ticks.

export function SettingsConfirmCard({
  client,
  card,
  live,
  inert,
  stale,
  workspaceId,
  onSending,
  onDone,
  onChanged,
  onCancel,
}: {
  client: SovaClient;
  card: SettingsCard;
  live: boolean;
  inert: boolean;
  stale: string;
  workspaceId: string;
  onSending: (on: boolean) => void;
  onDone: () => void;
  /** Something changed since this card, or its first day passed: read the client again. */
  onChanged: () => void;
  onCancel: () => void;
}) {
  const connected = useOnline();
  const [safe, setSafe] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<SettingsOutcome | null>(null);
  const busy = useRef(false);
  const ready = connected && !sending && outcome !== 'off' && (!card.warning || safe);

  async function onConfirm() {
    if (busy.current || !live || inert || !ready) return;
    busy.current = true;
    setSending(true);
    onSending(true);
    const result = await confirmSovaSettings(createBrowserSupabase(), workspaceId, client.id, card, safe);
    busy.current = false;
    setSending(false);
    onSending(false);
    setOutcome(result);
    if (result === 'saved') onDone();
    if (result === 'changed' || result === 'past') onChanged();
  }

  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, outcome, connected]);

  const problem = outcome === 'failed' ? 'Couldn’t save. Nothing changed.' : outcome === 'unknown' ? 'No answer, so it may or may not have saved. Try again: that changes nothing if it has.' : null;
  const temporary = card.ask.kind === 'temporary';
  const tint = card.tint ? <p className={meal.tint}>{card.tint}</p> : null;
  const after = live ? <p className={base.fine}>{card.after}</p> : null;
  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label={card.label}>
      <p className={base.lab}>{card.label}</p>
      {live ? (
        <>
          <div className={base.row}>
            <span className={base.grow}>
              <b>{client.name}</b>
              <small>{card.sub}</small>
            </span>
          </div>
          {card.note ? <p className={base.fine}>{card.note}</p> : null}
          {temporary ? null : tint}
          {card.was ? (
            <div className={meal.was}>
              {card.was.map((w) => (
                <div key={w.label}>
                  <small>{w.label}</small>
                  {w.text}
                </div>
              ))}
            </div>
          ) : null}
          {temporary ? tint : null}
          {card.days ? (
            <dl className={own.days}>
              {card.days.map((d) => (
                <div key={d.day}>
                  <dt>{d.day}</dt>
                  <dd>{d.text}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {card.total ? (
            <div className={meal.tot}>
              <span>Week total</span>
              <span>{card.total}</span>
            </div>
          ) : null}
          {card.warning ? (
            <>
              <p className={base.warn}>
                <WarnIcon />
                {card.warning}
              </p>
              <label className={styles.tick}>
                <input type="checkbox" checked={safe} disabled={sending} onChange={() => setSafe(!safe)} />
                I’ve checked this is safe for this client
              </label>
            </>
          ) : null}
        </>
      ) : (
        <p className={base.fine}>{stale}</p>
      )}
      {outcome === 'off' ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          <span>{assistantSwitchWords.answer(client.name.split(' ')[0] || client.name)} Nothing changed.</span>
        </p>
      ) : null}
      {problem && live ? (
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
      {temporary ? after : null}
      <div className={`${base.btns} ${styles.btns} ${own.fit}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} disabled={sending} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
          {sending ? 'Saving…' : problem && live ? 'Try again' : card.confirm}
        </button>
      </div>
      {temporary ? null : after}
    </fieldset>
  );
}
