'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, PRICE_TIERS } from '@caltracker/shared';
import { Button, Card } from '@/components/ui';
import billingStyles from '@/components/billing/billing.module.css';
import { startCheckout } from './actions';
import styles from './subscription.module.css';

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
type Interval = 'monthly' | 'yearly';
type Tier = 'solo' | 'pro' | 'studio';

type RazorpayCheckout = new (options: Record<string, unknown>) => { open(): void; on(event: string, cb: () => void): void };
declare global {
  interface Window {
    Razorpay?: RazorpayCheckout;
  }
}

function loadCheckoutScript(): Promise<RazorpayCheckout> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('checkout script missing')));
    script.onerror = () => reject(new Error('checkout script failed'));
    document.head.appendChild(script);
  });
}

/**
 * Plan picker on Settings → Subscription. The buttons are disabled for as long as a checkout is starting or open, so a
 * double tap can't create two subscriptions. Paying only starts the payment: the plan switches on when Razorpay confirms
 * it to our server, so after a payment this says "processing" and refreshes the page.
 */
export function ChoosePlan({ onStart = startCheckout }: { onStart?: typeof startCheckout }) {
  const router = useRouter();
  const [interval, setInterval] = useState<Interval>('monthly');
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const lock = useRef(false);
  // Once a payment went through, the buttons stay off until the page is reloaded: until the webhook links the new
  // subscription, another tap would start (and charge) a second one.
  const [paid, setPaid] = useState(false);
  const disabled = busy || pending || paid;

  function choose(tier: Tier) {
    if (lock.current || paid) return;
    lock.current = true;
    setBusy(true);
    setMessage(null);
    startTransition(async () => {
      const release = () => {
        lock.current = false;
        setBusy(false);
      };
      try {
        const started = await onStart({ tier, interval });
        if (!started.ok) {
          setMessage(errorMessage(started.code));
          return release();
        }
        const Razorpay = await loadCheckoutScript();
        const checkout = new Razorpay({
          key: started.keyId,
          subscription_id: started.subscriptionId,
          name: 'Sovafit',
          handler: () => {
            setPaid(true);
            setMessage('Thank you! Your payment is being confirmed. Your plan switches on in a moment.');
            router.refresh();
          },
          modal: { ondismiss: release },
        });
        checkout.on('payment.failed', () => setMessage('The payment did not go through. You were not charged; please try again.'));
        checkout.open();
      } catch {
        setMessage(errorMessage('checkout_failed'));
        release();
      }
    });
  }

  return (
    <Card className={`${billingStyles.section} ${styles.card}`} aria-labelledby="plans-title">
      <h2 id="plans-title" className={billingStyles.sectionTitle}>
        Choose a plan
      </h2>
      <div role="group" aria-label="Billing period" className={styles.intervalRow}>
        {(['monthly', 'yearly'] as const).map((value) => (
          <Button key={value} variant={interval === value ? 'primary' : 'secondary'} aria-pressed={interval === value} disabled={disabled} onClick={() => setInterval(value)}>
            {value === 'monthly' ? 'Monthly' : 'Yearly'}
          </Button>
        ))}
      </div>
      <ul className={styles.planList}>
        {PRICE_TIERS.filter((t) => t.code !== 'free').map((t) => (
          <li key={t.code} className={styles.planRow}>
            <span>{`${t.name}: up to ${t.clientLimit} clients`}</span>
            <Button variant="primary" disabled={disabled} aria-busy={disabled} onClick={() => choose(t.code as Tier)}>
              {`Choose ${t.name}`}
            </Button>
          </li>
        ))}
      </ul>
      <p className={billingStyles.muted} role="status">
        {message ?? 'You pay on the secure Razorpay page. Your plan starts when the payment is confirmed.'}
      </p>
    </Card>
  );
}
