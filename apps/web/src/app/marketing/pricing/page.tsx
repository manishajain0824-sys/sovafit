import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { PricingCalculator } from '@/components/site/pricing-calculator';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps, price } from '@/components/site/site';
import { marketFor } from '@/lib/marketing/region';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit pricing' },
  description:
    'Every feature in every plan. Priced by how many active clients you coach, free for up to 5.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href } = site;
  return (
    <SiteShell site={site} current="pricing">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Pay for the clients you coach</h1>
          <p className={cx('lede')}>
            Every feature in every plan. Priced by how many active clients you
            coach, and your clients get the iPhone app free.
          </p>
          <div className={cx('cta')} data-herocta="">
            <a className={cx('btn')} href={href('/signup')}>
              Start 30-day free trial
            </a>
            <small>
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
              No card needed
            </small>
          </div>
          {region === 'us' && (
            <ul className={cx('trust')}>
              <li>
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
                Pay by card. Cancel any time from Settings.
              </li>
              <li>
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
                Nothing is deleted if you change plans
              </li>
            </ul>
          )}{' '}
          {region === 'in' && (
            <ul className={cx('trust')}>
              <li>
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
                Secure card or UPI AutoPay payments
              </li>
              <li>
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
                Change plans from Settings
              </li>
              <li>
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
                Nothing is deleted if you change plans
              </li>
            </ul>
          )}
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <PricingCalculator
            market={marketFor(region)}
            signupHref={href('/signup')}
            contactHref={href('/contact')}
          />
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>All plans</h2>
            <p className={cx('sub')}>
              Pick the plan that fits how many active clients you coach. Yearly
              billing gets 2 months free.
            </p>
          </div>
          <div className={cx('tbl')} role="table" aria-label="All plans">
            <div className={cx('trow hd')} role="row">
              <span role="columnheader">Plan</span>
              <span role="columnheader">Active clients</span>
              <span role="columnheader">Monthly</span>
              <span role="columnheader">Yearly, 2 months free</span>
            </div>
            <div className={cx('trow')} role="row" data-row="free">
              <span className={cx('nm')} role="cell">
                Free
              </span>
              <span className={cx('cl')} role="cell">
                up to 5
              </span>
              <span className={cx('mo')} role="cell">
                <span data-p="free.m">{price(region, 'free.m')}</span>
                <small className={cx('u')}>a month</small>
              </span>
              <span className={cx('yr')} role="cell">
                Free, always
              </span>
            </div>
            <div className={cx('trow')} role="row" data-row="solo">
              <span className={cx('nm')} role="cell">
                Solo
              </span>
              <span className={cx('cl')} role="cell">
                up to 15
              </span>
              <span className={cx('mo')} role="cell">
                <span data-p="solo.m">{price(region, 'solo.m')}</span>
                <small className={cx('u')}>a month</small>
              </span>
              <span className={cx('yr')} role="cell">
                <span data-p="solo.y">{price(region, 'solo.y')}</span>
                <small className={cx('u')}>a year</small>
              </span>
            </div>
            <div className={cx('trow')} role="row" data-row="pro">
              <span className={cx('nm')} role="cell">
                Pro<small>Most coaches</small>
              </span>
              <span className={cx('cl')} role="cell">
                up to 30
              </span>
              <span className={cx('mo')} role="cell">
                <span data-p="pro.m">{price(region, 'pro.m')}</span>
                <small className={cx('u')}>a month</small>
              </span>
              <span className={cx('yr')} role="cell">
                <span data-p="pro.y">{price(region, 'pro.y')}</span>
                <small className={cx('u')}>a year</small>
              </span>
            </div>
            <div className={cx('trow')} role="row" data-row="studio">
              <span className={cx('nm')} role="cell">
                Studio
              </span>
              <span className={cx('cl')} role="cell">
                up to 50
              </span>
              <span className={cx('mo')} role="cell">
                <span data-p="studio.m">{price(region, 'studio.m')}</span>
                <small className={cx('u')}>a month</small>
              </span>
              <span className={cx('yr')} role="cell">
                <span data-p="studio.y">{price(region, 'studio.y')}</span>
                <small className={cx('u')}>a year</small>
              </span>
            </div>
          </div>
          <div className={cx('tfoot')}>
            <span>
              More than 50 clients? <a href={href('/contact')}>Contact us</a>{' '}
              and we will set up a plan.
            </span>
            {region === 'in' && <span>All prices include GST.</span>}
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>Try all of it for 30 days</h2>
            <p className={cx('sub')}>
              What happens during the trial, after it, and for your clients.
            </p>
          </div>
          <ul className={cx('pts')}>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                  <path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" />
                </svg>
              </span>
              <b>During the trial</b>Free for 30 days with up to 15 clients.
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />
                </svg>
              </span>
              <b>After 30 days</b>After that, stay free with up to 5, or choose
              a paid plan.
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="9" cy="8" r="3.5" />
                  <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
                  <path d="M16 4.8a3.5 3.5 0 010 6.4M18.5 14.8c1.7.8 2.7 2.5 3 5.2" />
                </svg>
              </span>
              <b>For your clients</b>The iPhone app is free, and nothing is ever
              deleted.
            </li>
          </ul>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>What’s included</h2>
          </div>
          <div className={cx('duo2')}>
            <div className={cx('card2')}>
              <h3 className={cx('h3')}>Your coach website</h3>
              <ul className={cx('ticks')}>
                <li>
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
                  Programs
                </li>
                <li>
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
                  Workout builder
                </li>
                <li>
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
                  Messages
                </li>
                <li>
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
                  Injuries and limitations
                </li>
                <li>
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
                  Community
                </li>
                <li>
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
                  InBody and progress
                </li>
                <li>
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
                  Forms
                </li>
                <li>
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
                  Nutrition targets
                </li>
              </ul>
            </div>
            <div className={cx('card2')}>
              <h3 className={cx('h3')}>Your clients’ iPhone app, free</h3>
              <ul className={cx('ticks')}>
                <li>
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
                  Log every workout
                </li>
                <li>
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
                  Earn collectible stickers
                </li>
                <li>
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
                  Message their coach
                </li>
                <li>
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
                  Tell you about an injury
                </li>
                <li>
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
                  See their progress
                </li>
                <li>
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
                  Swap a session, if allowed
                </li>
                <li>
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
                  Your private community
                </li>
                <li>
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
                  Log meals against targets
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')} id="questions">
        <div className={cx('wrap')}>
          <div className={cx('fgrid2')}>
            <div className={cx('head')}>
              <h2 className={cx('h2')}>Questions coaches ask first</h2>
              <p className={cx('sub')}>
                Something else?{' '}
                <a className={cx('tlink')} href={href('/contact')}>
                  Send us a message
                </a>
                .
              </p>
            </div>
            <div className={cx('faq')}>
              <details>
                <summary>
                  What counts as an active client?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  A client who has accepted your invite. A pending invite holds
                  a seat until it is accepted or you cancel it. Clients you
                  remove no longer count.
                </p>
              </details>
              <details>
                <summary>
                  What happens when my trial ends?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  You move to the Free plan, which covers 5 clients. If you have
                  more than 5, you choose who stays active. Nothing is deleted,
                  and we never asked for a card, so nothing is charged.
                </p>
              </details>
              <details>
                <summary>
                  What if I go over my plan?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  You can’t invite more clients until you upgrade or free up a
                  seat. If you move to a smaller plan, you choose who stays
                  active and the others are paused. A paused client can’t use
                  the app until you make them active again. Nothing is deleted.
                  You just can’t change their programming until they are active
                  again.
                </p>
              </details>
              <details>
                <summary>
                  Can I change or cancel any time?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  Yes. Upgrades start right away. Downgrades and cancellations
                  take effect at the end of the period you have paid for.
                </p>
              </details>
              <details>
                <summary>
                  Do my clients pay?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>No. The iPhone app is free for them.</p>
              </details>
              <details>
                <summary>
                  How do I pay?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                {region === 'us' && (
                  <p>By card. Payments are processed securely.</p>
                )}
                {region === 'in' && (
                  <p>
                    By card or UPI AutoPay. Payments are processed securely, and
                    every price includes GST.
                  </p>
                )}
              </details>
              <details>
                <summary>
                  Do you offer gym plans?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  They are coming soon, for gyms with a team of trainers. Leave
                  your email on the{' '}
                  <a className={cx('tlink')} href={href('/gyms')}>
                    gym plans page
                  </a>{' '}
                  and we will tell you when they open.
                </p>
              </details>
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('banner')}>
            <p>
              <b>Gym plans</b>
              <span className={cx('soon')}>Coming soon</span>
              <span className={cx('bt')}>
                For gyms and studios with a team of trainers.
              </span>
            </p>
            <a className={cx('tlink')} href={href('/gyms')}>
              See gym plans
            </a>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('close')} style={{ marginTop: '0' }}>
            <div className={cx('photo')} aria-hidden="true" />
            <div>
              <h2 className={cx('h2')}>Try it with your next client</h2>
              <p className={cx('sub')}>
                Build a workout today and invite a client to the app. Free for
                30 days.
              </p>
            </div>
            <div className={cx('cta')}>
              <a className={cx('btn')} href={href('/signup')}>
                Start 30-day free trial
              </a>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
