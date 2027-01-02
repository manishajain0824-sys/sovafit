'use client';

import { useEffect, useRef, useState } from 'react';
import { assistantSwitchWords, type SwitchCard, type UnitsAsk } from '@caltracker/shared';
import { confirmSovaSwitch, type SwitchOutcome } from '@/lib/sova/switch-confirm';
import type { SovaClient } from '@/lib/sova/tools';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ChipButton, ChipRow, useOnline } from './chat-bits';
import { WarnIcon } from './icons';
import meal from './meal.module.css';
import own from './settings.module.css';
import base from './sova.module.css';
import styles from './workout.module.css';

// Workout swaps for one client or everyone, or the coach's own units (drawing swapunits-v1). Like the other Confirm
// cards, its button's click handler is the only caller of the write.

export function SwitchConfirmCard({
  client,
  card,
  live,
  inert,
  stale,
  workspaceId,
  onSending,
  onDone,
  onChanged,
  onKeep,
  onCancel,
}: {
  client: SovaClient | null;
  card: SwitchCard;
  live: boolean;
  inert: boolean;
  stale: string;
  workspaceId: string;
  onSending: (on: boolean) => void;
  onDone: (ticked: boolean) => void;
  /** Something changed since this card: read it again. */
  onChanged: () => void;
  /** "Keep miles": the same card with the distance left alone. */
  onKeep: (label: string, ask: UnitsAsk) => void;
  onCancel: () => void;
}) {
  const connected = useOnline();
  const [ticked, setTicked] = useState(true);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<SwitchOutcome | null>(null);
  const busy = useRef(false);
  const ready = connected && !sending && outcome !== 'off';

  async function onConfirm() {
    if (busy.current || !live || inert || !ready) return;
    busy.current = true;
    setSending(true);
    onSending(true);
    const result = await confirmSovaSwitch(createBrowserSupabase(), workspaceId, client?.id ?? null, card, ticked);
    busy.current = false;
    setSending(false);
    onSending(false);
    setOutcome(result);
    if (result === 'saved') onDone(ticked);
    if (result === 'changed') onChanged();
  }

  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, outcome, connected]);

  const problem = outcome === 'failed' ? 'Couldn’t save. Nothing changed.' : outcome === 'unknown' ? 'No answer, so it may or may not have saved. Try again: that changes nothing if it has.' : null;
  const pairs = card.was.flatMap((now, i) => (i % 2 === 0 ? [[now, card.was[i + 1]!]] : []));
  const { keep } = card;
  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label={card.label}>
      <p className={base.lab}>{card.label}</p>
      {live ? (
        <>
          {card.row ? (
            <div className={base.row}>
              <span className={base.grow}>
                <b>{card.row.title}</b>
                {card.row.sub ? <small>{card.row.sub}</small> : null}
              </span>
            </div>
          ) : null}
          {pairs.map((pair) => (
            <div key={pair[0]!.label} className={meal.was}>
              {pair.map((w) => (
                <div key={w.label}>
                  <small>{w.label}</small>
                  {w.text}
                </div>
              ))}
            </div>
          ))}
          {card.lines.map((l) => (
            <p key={l} className={base.fine}>
              {l}
            </p>
          ))}
          {card.warning ? (
            <p className={base.warn}>
              <WarnIcon />
              <span>{card.warning}</span>
            </p>
          ) : null}
          {card.after ? <p className={base.fine}>{card.after}</p> : null}
          {card.tick ? (
            <label className={styles.tick}>
              <input type="checkbox" checked={ticked} disabled={sending} onChange={() => setTicked(!ticked)} />
              {card.tick}
            </label>
          ) : null}
        </>
      ) : (
        <p className={base.fine}>{stale}</p>
      )}
      {outcome === 'off' && client ? (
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
      <div className={`${base.btns} ${styles.btns} ${own.fit}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} disabled={sending} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
          {sending ? 'Saving…' : problem && live ? 'Try again' : card.confirm}
        </button>
      </div>
      {live && keep && !sending ? (
        <ChipRow>
          <ChipButton label={keep.label} onClick={() => onKeep(keep.label, keep.ask)} />
        </ChipRow>
      ) : null}
    </fieldset>
  );
}
