'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Chip } from '@/components/ui';
import { Facts } from './facts';
import type { Offer } from './offer';
import { SeatsCard } from './seats-card';
import { WORDS } from './words';
import styles from './subscription.module.css';

const Paid = createContext<(offer: Offer) => void>(() => undefined);
/** Tells the page that Razorpay took the payment (or the card, on the trial). */
export const useOnPaid = () => useContext(Paid);

/** Looks again every 5 seconds for 2 minutes, then every 30 seconds. */
const QUICK = 5_000;
const QUICK_TIMES = 24;
const SLOW = 30_000;

/**
 * The cards of Settings › Subscription. After paying, until our server has Razorpay's confirmation, "Confirming" takes their
 * place and the page looks again by itself. `running` and `chosen` are what the database says, never the payment window.
 */
export function CheckoutStage({ running, chosen, seatsInUse, children }: {
  /** A paid plan runs. */
  running: boolean;
  /** A plan is approved and waits for its first payment (Solo, chosen on the trial). */
  chosen: boolean;
  /** Null while client limits don't apply. */
  seatsInUse: number | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [paid, setPaid] = useState<Offer | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  if (paid && (running || (paid.onTrial && chosen))) setPaid(null);

  useEffect(() => {
    if (!paid) return;
    title.current?.focus();
    let times = 0;
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      timer = setTimeout(() => {
        times += 1;
        if (!document.hidden) router.refresh();
        again();
      }, times < QUICK_TIMES ? QUICK : SLOW);
    };
    router.refresh();
    again();
    return () => clearTimeout(timer);
  }, [paid, router]);

  if (!paid) return <Paid value={setPaid}>{children}</Paid>;
  return (
    <>
      <Card className={styles.hero} data-testid="plan-card">
        <div className={styles.heroHead}>
          <h2 ref={title} tabIndex={-1} className={styles.heroTitle}>{WORDS.plan(paid.name)}</h2>
          <Chip tone="neutral">{WORDS.chipConfirming}</Chip>
        </div>
        <Facts rows={[
          { label: WORDS.price, value: paid.interval === 'yearly' ? WORDS.aYear(paid.price) : WORDS.aMonth(paid.price) },
          { label: paid.next.label, value: paid.next.day },
        ]} />
        <p className={styles.planNote} role="status" data-ph-safe="">{paid.onTrial ? WORDS.confirmingTrial : WORDS.confirming}</p>
      </Card>
      {seatsInUse === null ? null : <SeatsCard used={seatsInUse} limit={paid.clientLimit} />}
    </>
  );
}
