'use client';

import { useRef, useState } from 'react';
import { assistantSwitchWords } from '@caltracker/shared';
import type { SovaCardSpec } from '@/lib/sova/loop';
import type { CardOutcome } from '@/lib/sova/saved-chat';
import { sendSovaCard } from '@/lib/sova/send';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { WarnIcon } from './icons';
import styles from './sova.module.css';

// Sova's Confirm card (drawing v3, screen 3; plan 3.3). The card's text is ours, built from checked arguments; the
// recipient is one fixed client id and the message id is made once when the card is drawn. This click handler is the
// only caller of the send (sova-imports.test.ts): a chat "yes" or anything the model says never sends. No autofocus,
// no form (Enter never confirms), and a second click while sending, or after it was sent, does nothing.

type State = 'ready' | 'sending' | 'sent' | 'failed' | 'not_client' | 'off' | 'cancelled';

const ENDED: Partial<Record<State, CardOutcome>> = { sent: 'confirmed', failed: 'failed', not_client: 'failed', off: 'failed', cancelled: 'cancelled' };

/** `onEnd`: how it ended, for the saved chat. */
export function ConfirmCard({ card, workspaceId, onEnd }: { card: SovaCardSpec; workspaceId: string; onEnd?: ((outcome: CardOutcome) => void) | undefined }) {
  const [state, setState] = useState<State>('ready');
  const [clientMsgId] = useState(() => crypto.randomUUID());
  const busy = useRef(false);
  const end = (next: State) => {
    setState(next);
    const outcome = ENDED[next];
    if (outcome) onEnd?.(outcome);
  };

  async function onConfirm() {
    if (busy.current) return;
    busy.current = true;
    setState('sending');
    const outcome = await sendSovaCard(createBrowserSupabase(), workspaceId, { clientId: card.clientId, body: card.body, clientMsgId });
    end(outcome);
    // Sent stays locked; a failure may be tried again with the same message id (stored once).
    if (outcome !== 'sent') busy.current = false;
  }

  const open = state === 'ready' || state === 'sending' || state === 'failed';
  return (
    <section className={styles.hero} aria-label={`Send a message to ${card.clientName}`}>
      <p className={styles.lab}>Send a message</p>
      <div className={styles.row}>
        <div className={styles.grow}>
          <b>To {card.clientName}</b>
          <small>1 client</small>
        </div>
      </div>
      <div className={styles.msg}>{card.body}</div>
      {card.tainted ? (
        <p className={styles.warn}>
          <WarnIcon />
          Suggested after reading client messages: check it
        </p>
      ) : null}
      {open ? (
        <>
          <div className={styles.btns}>
            <button type="button" className={`${styles.btn} ${styles.sec}`} disabled={state === 'sending'} onClick={() => end('cancelled')}>
              Cancel
            </button>
            <button type="button" className={`${styles.btn} ${styles.pri}`} disabled={state === 'sending'} onClick={() => void onConfirm()}>
              Confirm
            </button>
          </div>
          <p className={styles.fine} role="status">
            {state === 'failed' ? 'Not sent. Check your connection, then press Confirm again.' : 'Nothing is sent until you press Confirm.'}
          </p>
        </>
      ) : (
        <p className={styles.done} role="status">
          {state === 'sent' ? `Sent to ${card.clientName}.` : state === 'not_client' ? `Not sent: ${card.clientName} is no longer your client.` : state === 'off' ? assistantSwitchWords.answer(card.clientName.split(' ')[0] || card.clientName) : 'Cancelled. Nothing was sent.'}
        </p>
      )}
    </section>
  );
}
