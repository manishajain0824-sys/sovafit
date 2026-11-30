'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  PRICE_TIERS,
  YEARLY_MONTHS,
  formatPrice,
  tierForClients,
  type BillingMarket,
} from '@caltracker/shared';
import { cx } from './cx';

// "How many clients do you coach?": the slider, plan chips and monthly/yearly switch on the pricing page, and the slim
// bar phones show while scrolling (behaviour from the approved mockup's site.js). Prices come from the shared price
// book (packages/shared/src/billing/price-book.ts), in the visitor's market.

const MAX = 60;
const START = 24;
const CHIPS = [
  { set: 5, plan: 'free', name: 'Free', note: 'up to 5' },
  { set: 15, plan: 'solo', name: 'Solo', note: 'up to 15' },
  { set: 30, plan: 'pro', name: 'Pro', note: 'up to 30' },
  { set: 50, plan: 'studio', name: 'Studio', note: 'up to 50' },
  { set: 60, plan: 'more', name: '50+', note: 'custom' },
] as const;

const TICK = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

export type CalculatorResult = {
  plan: string;
  /** "pro", or "more" above 50 clients. */
  code: string;
  price: string;
  per: string;
  line: string;
  note: string;
  cta: string;
  nc: string;
  spoken: string;
};

/** What the calculator shows for `n` clients. Pure, so it is unit-tested. */
export function calculate(
  n: number,
  yearly: boolean,
  market: BillingMarket,
  /** Only once Sovafit is GST-registered (SITE_GST_REGISTERED). */
  gstIncluded = false,
): CalculatorResult {
  const tier = tierForClients(n);
  if (!tier) {
    return {
      plan: 'Custom',
      code: 'more',
      price: 'Let’s talk',
      per: '',
      line: 'More than 50 clients: contact us and we will set up a plan.',
      note: '',
      cta: 'Contact us',
      nc: 'A person replies within one working day.',
      spoken: 'More than 50 active clients, contact us',
    };
  }
  const base = tier.monthlyMinor[market];
  const shown = formatPrice(yearly ? base * YEARLY_MONTHS : base, market);
  const unit = base === 0 ? '' : yearly ? 'a year' : 'a month';
  const gst = market === 'inr' && gstIncluded ? ', incl. GST' : '';
  const last = tier === PRICE_TIERS[PRICE_TIERS.length - 1];
  return {
    plan: tier.name,
    code: tier.code,
    price: shown,
    per: unit ? unit + gst : '',
    line: `Up to ${tier.clientLimit} active clients. ${base > 0 && yearly ? `About ${formatPrice((base * YEARLY_MONTHS) / 12, market)} a month, with 2 months free.` : ''}`.trim(),
    note: last
      ? 'More than 50 clients? Contact us and we will set up a plan.'
      : 'No surprise charges. You choose when to change plans.',
    cta: 'Start 30-day free trial',
    nc: '',
    spoken: `${n} active ${n === 1 ? 'client' : 'clients'}, ${tier.name}, ${shown}${unit ? ` ${unit}` : ''}`,
  };
}

export function PricingCalculator({
  market,
  gstIncluded,
  signupHref,
  contactHref,
}: {
  market: BillingMarket;
  gstIncluded: boolean;
  signupHref: string;
  contactHref: string;
}) {
  const [n, setN] = useState(START);
  const [yearly, setYearly] = useState(false);
  const [live, setLive] = useState('');
  const [barOn, setBarOn] = useState(false);
  const r = calculate(n, yearly, market, gstIncluded);
  const announce = useRef(false);

  const set = (v: number, speak: boolean) => {
    announce.current = speak;
    setN(Math.max(1, Math.min(MAX, v)));
  };

  useEffect(() => {
    if (announce.current) setLive(r.spoken);
    announce.current = false;
  }, [r.spoken]);

  // The table of plans further down highlights the visitor's row.
  useEffect(() => {
    const you = cx('is-you');
    document
      .querySelectorAll<HTMLElement>('[data-row]')
      .forEach((row) => row.classList.toggle(you, row.dataset.row === r.code));
  }, [r.code]);

  // Phones: the slim bar shows once the top button has scrolled away, and hides again over the footer.
  useEffect(() => {
    const hero = document.querySelector('[data-herocta]');
    const foot = document.querySelector('[data-foot]');
    if (!hero || !window.IntersectionObserver) return;
    const seen: Record<string, boolean> = {};
    const io = new IntersectionObserver((entries) => {
      entries.forEach(
        (e) => (seen[e.target === hero ? 'hero' : 'foot'] = e.isIntersecting),
      );
      setBarOn(seen.hero === false && !seen.foot);
    });
    io.observe(hero);
    if (foot) io.observe(foot);
    return () => io.disconnect();
  }, []);

  const go = r.code === 'more' ? contactHref : signupHref;
  return (
    <>
      <div className={cx('calc')}>
        <div className={cx('ask')}>
          <h2>How many clients do you coach?</h2>
          <div className={cx('num')}>
            <output htmlFor="clients-range">{n > 50 ? '50+' : n}</output>
            <span>{n === 1 ? 'active client' : 'active clients'}</span>
            <span className={cx('step')}>
              <button
                type="button"
                aria-label="One client fewer"
                onClick={() => set(n - 1, true)}
              >
                −
              </button>
              <button
                type="button"
                aria-label="One more client"
                onClick={() => set(n + 1, true)}
              >
                +
              </button>
            </span>
          </div>
          <input
            id="clients-range"
            className={cx('range')}
            type="range"
            min={1}
            max={MAX}
            step={1}
            value={n}
            aria-label="Number of active clients"
            aria-valuetext={r.spoken}
            style={
              { '--pct': `${((n - 1) / (MAX - 1)) * 100}%` } as CSSProperties
            }
            onChange={(e) => set(Number(e.target.value), false)}
            onPointerUp={() => setLive(r.spoken)}
            onKeyUp={() => setLive(r.spoken)}
          />
          <div
            className={cx('pchips')}
            role="group"
            aria-label="Jump to a plan"
          >
            {CHIPS.map((c) => (
              <button
                key={c.plan}
                type="button"
                aria-current={c.plan === r.code ? 'true' : undefined}
                onClick={() => set(c.set, true)}
              >
                <b>{c.name}</b>
                <span>{c.note}</span>
              </button>
            ))}
          </div>
          <div className={cx('bill')} role="group" aria-label="Billing">
            <button
              type="button"
              aria-pressed={!yearly}
              onClick={() => {
                announce.current = true;
                setYearly(false);
              }}
            >
              Monthly
            </button>
            <button
              type="button"
              aria-pressed={yearly}
              onClick={() => {
                announce.current = true;
                setYearly(true);
              }}
            >
              Yearly (2 free)
            </button>
          </div>
          <p className={cx('every under')}>Pay yearly and get 2 months free.</p>
        </div>
        <div className={cx('res')}>
          <p className={cx('pl')} style={{ marginTop: 0 }}>
            Your plan: <b>{r.plan}</b>
          </p>
          <p className={cx('pr')}>
            <span>{r.price}</span>
            <small>{r.per}</small>
          </p>
          <p className={cx('ln')}>{r.line}</p>
          <p className={cx('nt')}>{r.note}</p>
          <ul className={cx('ticks rt')}>
            <li>{TICK}Monthly or yearly billing</li>
            <li>{TICK}Your clients&apos; app is free</li>
            <li>{TICK}Change plans any time</li>
          </ul>
          <a className={cx('btn')} href={go}>
            {r.cta}
          </a>
          <p className={cx('nc')}>{r.nc}</p>
          <p className={cx('vh')} aria-live="polite">
            {live}
          </p>
        </div>
      </div>
      <div className={cx(barOn ? 'sbar on' : 'sbar')} aria-hidden={!barOn}>
        <p>
          <b>{r.code === 'more' ? 'More than 50 clients' : r.plan}</b>
          <span>{r.price + (r.per ? ` ${r.per}` : '')}</span>
        </p>
        <a className={cx('btn sm')} href={go} tabIndex={barOn ? undefined : -1}>
          {r.cta}
        </a>
      </div>
    </>
  );
}
