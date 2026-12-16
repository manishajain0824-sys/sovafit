'use client';

import { useState } from 'react';
import {
  PRICE_TIERS,
  YEARLY_MONTHS,
  formatPrice,
  tierForClients,
  type BillingMarket,
} from '@caltracker/shared';
import s from './r7/r7.module.css';

// Pricing page (r7): "How many clients do you coach?" as five choices, monthly or yearly, and the four plans with the
// matching one highlighted (on a phone it is the open row). Prices come from the shared price book
// (packages/shared/src/billing/price-book.ts), in the visitor's market.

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
    cta: 'Start free trial',
    nc: '',
    spoken: `${n} active ${n === 1 ? 'client' : 'clients'}, ${tier.name}, ${shown}${unit ? ` ${unit}` : ''}`,
  };
}

/** The price in the other market ("₹1,499 in India" next to dollars), so both currencies are visible. '' when free. */
export function otherMarketPrice(n: number, yearly: boolean, market: BillingMarket): string {
  const tier = tierForClients(n);
  const other: BillingMarket = market === 'inr' ? 'usd' : 'inr';
  const base = tier?.monthlyMinor[other] ?? 0;
  if (!tier || base === 0) return '';
  const price = formatPrice(yearly ? base * YEARLY_MONTHS : base, other);
  return `${price} ${other === 'inr' ? 'in India' : 'elsewhere'}`;
}

/** The five answers to "How many clients do you coach?": the top of each plan, and more than 50. */
const CHOICES = [
  { n: 5, label: 'Up to 5', short: '5', name: 'Up to 5 clients, Free' },
  { n: 15, label: 'Up to 15', short: '15', name: 'Up to 15 clients, Solo' },
  { n: 30, label: 'Up to 30', short: '30', name: 'Up to 30 clients, Pro' },
  { n: 50, label: 'Up to 50', short: '50', name: 'Up to 50 clients, Studio' },
  { n: 51, label: '50+', short: '50+', name: 'More than 50 clients, 50+' },
] as const;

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
  const [n, setN] = useState(30);
  const [yearly, setYearly] = useState(false);
  const picked = calculate(n, yearly, market, gstIncluded);
  return (
    <div className={s.picker}>
      <div className={s.ask}>
        <h2 className={s.askH} id="clients-q">
          How many clients do you coach?
        </h2>
        <div className={s.choices} role="group" aria-labelledby="clients-q">
          {CHOICES.map((c) => (
            <button
              key={c.n}
              type="button"
              aria-pressed={n === c.n}
              aria-label={c.name}
              data-code={tierForClients(c.n)?.code ?? 'more'}
              onClick={() => setN(c.n)}
            >
              <span className={s.long}>{c.label}</span>
              <span className={s.short}>{c.short}</span>
            </button>
          ))}
        </div>
        <div className={s.billing} role="group" aria-label="Billing">
          <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>
            Monthly
          </button>
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>
            Yearly <span className={s.save}>2 months free</span>
          </button>
        </div>
      </div>
      <div className={s.results}>
        <p className={s.vh} aria-live="polite">
          {picked.spoken}
        </p>
        <ul className={s.planCards}>
          {PRICE_TIERS.map((tier) => {
            const r = calculate(tier.clientLimit, yearly, market, gstIncluded);
            // Both prices ride along, so a static copy of the page (the owner's preview) can switch them too.
            const m = calculate(tier.clientLimit, false, market, gstIncluded);
            const y = calculate(tier.clientLimit, true, market, gstIncluded);
            const on = picked.code === tier.code;
            return (
              <li key={tier.code} className={s.planCard} data-on={on ? '' : undefined} data-row={tier.code}>
                <div className={s.planTop}>
                  <h3>{tier.name}</h3>
                  <span className={s.who}>Up to {tier.clientLimit} active clients</span>
                </div>
                <p className={s.planPrice} data-m={m.price} data-y={y.price} data-mper={m.per || 'always'} data-yper={y.per || 'always'}>
                  <span>{r.price}</span>
                  <small>{r.per || 'always'}</small>
                </p>
                <div className={s.planMore}>
                  {otherMarketPrice(tier.clientLimit, yearly, market) ? (
                    <p className={s.planAlt}>{otherMarketPrice(tier.clientLimit, yearly, market)}</p>
                  ) : null}
                  {yearly && r.per ? <p className={s.planLine}>{r.line.replace(/^Up to \d+ active clients\. /, '')}</p> : null}
                  <a className={on ? s.btn : `${s.btn} ${s.quiet}`} href={signupHref}>
                    Start free trial
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
        <div className={s.over} data-on={picked.code === 'more' ? '' : undefined}>
          <p>
            <b>More than 50 clients?</b> Let’s talk. We will set up a plan for you.
          </p>
          <a className={s.link} href={contactHref}>
            Contact us
          </a>
        </div>
      </div>
    </div>
  );
}
