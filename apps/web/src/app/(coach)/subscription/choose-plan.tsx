'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, type BillingMarket, type RenewalConsentWords } from '@caltracker/shared';
import { AdaptiveDialog, Button, Card, type AdaptiveDialogHandle } from '@/components/ui';
import { Segment } from '@/components/ui/painter-kit';
import billingStyles from '@/components/billing/billing.module.css';
import { startCheckout } from './actions';
import { useOnPaid } from './checkout-stage';
import { Facts } from './facts';
import { Icon } from './line-icon';
import { offerFor, PAID_TIERS, type Interval, type Offer, type Tier } from './offer';
import { planPrice } from './plan-view';
import { PlanWords } from './plan-words';
import { WORDS } from './words';
import styles from './subscription.module.css';

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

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

const clock = () => Date.now();

/**
 * Choosing a plan: the list, then one small step with the price, the next payment and a box that starts empty. Razorpay's
 * window opens only once the box is ticked and our server saved it. The buttons stay off for as long as a checkout is starting
 * or open, so a double tap can't create two subscriptions. Paying only starts the payment: the plan switches on when Razorpay
 * confirms it to our server (see CheckoutStage).
 */
export function ChoosePlan({ words, market, trialEndsAt = null, onStart = startCheckout }: {
  words: RenewalConsentWords;
  market: BillingMarket;
  trialEndsAt?: string | null;
  onStart?: typeof startCheckout;
}) {
  const router = useRouter();
  const onPaid = useOnPaid();
  const [interval, setInterval] = useState<Interval>('monthly');
  const [offer, setOffer] = useState<Offer | null>(null);
  const [ticked, setTicked] = useState(false);
  const [missing, setMissing] = useState(false);
  const [starting, setStarting] = useState(false);
  // Razorpay's window is open.
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Once a payment went through, the buttons stay off until the page is reloaded: until the webhook links the new
  // subscription, another tap would start (and charge) a second one.
  const [paid, setPaid] = useState(false);
  const lock = useRef(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Refused because something changed: the page is read again once the dialog closes.
  const stale = useRef(false);
  // On a small phone the reason is below the edge of the sheet: bring it into view, or pressing seems to do nothing.
  useEffect(() => {
    if (problem) problemBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const box = useRef<HTMLInputElement>(null);
  const ids = useId();
  const disabled = starting || open || paid;

  function choose(tier: Tier) {
    if (disabled || lock.current) return;
    setTicked(false);
    setMissing(false);
    setProblem(null);
    const next = offerFor({ tier, interval, market, words, trialEndsAt, now: clock() });
    setMessage(next ? null : errorMessage('checkout_unavailable'));
    setOffer(next);
  }

  async function pay(chosen: Offer) {
    if (lock.current || paid) return;
    if (!ticked) {
      setMissing(true);
      box.current?.focus();
      return;
    }
    lock.current = true;
    setStarting(true);
    setProblem(null);
    const release = () => {
      lock.current = false;
      setStarting(false);
      setOpen(false);
    };
    try {
      const started = await onStart({ tier: chosen.tier, interval: chosen.interval, consent: chosen.consent });
      if (!started.ok) {
        // Another first payment than the dialog showed (the trial ended meanwhile): ask again with the right one.
        if (started.code === 'checkout_first_payment') {
          setOffer(offerFor({ tier: chosen.tier, interval: chosen.interval, market, words, trialEndsAt, firstPaymentAt: started.firstPaymentAt ?? null, now: clock() }));
          setTicked(false);
        }
        stale.current = started.code !== 'checkout_failed' && started.code !== 'checkout_busy';
        setProblem(started.code === 'checkout_failed' ? WORDS.couldNotOpen : errorMessage(started.code));
        return release();
      }
      const Razorpay = await loadCheckoutScript();
      const checkout = new Razorpay({
        key: started.keyId,
        subscription_id: started.subscriptionId,
        name: 'Sovafit',
        handler: () => {
          setPaid(true);
          setMessage(chosen.onTrial ? WORDS.confirmingTrial : WORDS.confirming);
          onPaid(chosen);
          router.refresh();
        },
        modal: { ondismiss: release },
      });
      checkout.on('payment.failed', () => setMessage(WORDS.paymentFailed));
      // Our dialog sits above everything else on the page, Razorpay's window included, so it has to go first.
      setOpen(true);
      await dialog.current?.close();
      checkout.open();
    } catch {
      setProblem(WORDS.couldNotOpen);
      release();
    }
  }

  return (
    <>
      <Card className={`${billingStyles.section} ${styles.card}`} aria-labelledby="plans-title">
        <h2 id="plans-title" className={billingStyles.sectionTitle}>{WORDS.choosePlan}</h2>
        <Segment
          className={styles.interval ?? ''}
          aria-label={WORDS.billingPeriod}
          value={interval}
          options={[{ value: 'monthly', label: WORDS.monthly }, { value: 'yearly', label: WORDS.yearly }]}
          onChange={(v) => !disabled && setInterval(v)}
        />
        <ul className={styles.planList}>
          {PAID_TIERS.map((t) => (
            <li key={t.code} className={styles.planRow}>
              <span className={styles.planText}>
                <strong>{t.name}</strong>
                <span>{WORDS.upToClients(t.clientLimit)}</span>
                <span>{planPrice(t.code, interval === 'yearly' ? 'year' : 'month', market)}</span>
              </span>
              <Button variant="secondary" size="compact" className={styles.choose} disabled={disabled} aria-busy={disabled} phSafe onClick={() => choose(t.code as Tier)}>
                <span>{WORDS.choose}<span className={styles.srOnly}>{` ${t.name}`}</span></span>
              </Button>
            </li>
          ))}
        </ul>
        <p className={styles.words} role="status">{message ?? WORDS.payNote}</p>
      </Card>

      {offer ? (
        <AdaptiveDialog
          ref={dialog}
          historyId="agree-plan"
          title={offer.title}
          titleSafe
          describedBy={`${ids}-facts`}
          busy={starting}
          stackFooterOnPhone
          className={`${styles.ask} ${styles.agreeSheet}`}
          onClose={() => {
            setOffer(null);
            if (stale.current) router.refresh();
            stale.current = false;
          }}
          footer={
            <>
              <Button variant="secondary" disabled={starting} data-waiting={starting ? '' : undefined} phSafe onClick={() => dialog.current?.requestClose()}>{WORDS.notNow}</Button>
              <Button pending={starting} data-waiting={starting ? '' : undefined} phSafe onClick={() => void pay(offer)}>{starting ? WORDS.opening : WORDS.toPayment}</Button>
            </>
          }
        >
          <Facts id={`${ids}-facts`} rows={offer.facts} />
          <div className={styles.agree} data-missing={missing ? '' : undefined}>
            <label className={styles.agreeRow}>
              <span className={styles.tick}>
                <input
                  ref={box}
                  type="checkbox"
                  checked={ticked}
                  disabled={starting}
                  aria-invalid={missing || undefined}
                  aria-describedby={missing ? `${ids}-missing` : undefined}
                  onChange={(e) => {
                    setTicked(e.target.checked);
                    setMissing(false);
                  }}
                />
                <Icon name="point" size={16} />
              </span>
              <span><PlanWords text={offer.sentence} /></span>
            </label>
            <div role="status">
              {missing ? <p id={`${ids}-missing`} className={styles.tickFirst}><Icon name="failed" size={16} />{WORDS.tickFirst}</p> : null}
            </div>
          </div>
          <p className={styles.planNote} data-testid="agree-note">{offer.note}</p>
          <div ref={problemBox} role="status" className={styles.live}>{problem ? <p className={styles.problem} data-ph-safe="">{problem}</p> : null}</div>
        </AdaptiveDialog>
      ) : null}
    </>
  );
}
