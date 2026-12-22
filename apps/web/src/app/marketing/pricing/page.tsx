import { TRIAL_LENGTH } from '@/lib/marketing/trial-copy';
import type { Metadata } from 'next';
import { PricingCalculator } from '@/components/site/pricing-calculator';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { marketFor } from '@/lib/marketing/region';

// Pricing (r7). One job: pick a plan in 30 seconds and see there is no risk.
export const metadata: Metadata = {
  title: { absolute: 'Sovafit pricing' },
  description: 'Every coaching feature on every plan. Priced by how many active clients you coach, free for up to 5.',
};

const COACH = ['Programs', 'Workout builder', 'Messages', 'Injuries and limitations', 'Community', 'InBody and progress', 'Forms', 'Nutrition targets'];
const CLIENT = [
  'Log every workout',
  'Earn collectible stickers',
  'Message their coach',
  'Tell you about an injury',
  'See their progress',
  'Swap a session, if allowed',
  'Your private community',
  'Log meals against targets',
];

function Q({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details>
      <summary>
        {q}
        <span className={s.pm} aria-hidden="true" />
      </summary>
      <p>{children}</p>
    </details>
  );
}

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href, claims } = site;
  // Payment lines only once coaches can actually pay (SITE_CHECKOUT_LIVE). The last line is the owner's choice.
  const trust = [
    ...(!claims.checkoutLive
      ? [site.trialOpen ? 'Paid plans open soon. Start free today.' : 'Paid plans open soon.']
      : region === 'in'
        ? ['Card or UPI AutoPay, handled by Razorpay', 'Change plans from Settings']
        : ['Pay by card. Cancel any time from Settings.']),
    'Nothing is deleted if you change plans.',
  ];
  return (
    <SiteShell site={site} current="pricing">
      <section className={s.pageHead}>
        <div className={s.wrap}>
          <h1 className={s.h1}>Pay for the clients you coach</h1>
          <p className={s.lede}>Priced by how many active clients you coach.</p>
        </div>
      </section>

      <section className={s.secTight}>
        <div className={s.wrap}>
          <PricingCalculator
            market={marketFor(region)}
            gstIncluded={claims.gstRegistered}
            signupHref={href('/signup')}
            cta={site.cta}
            contactHref={href('/contact')}
          />
          <ul className={s.trust}>
            {trust.map((line) => (
              <li key={line}>{line}</li>
            ))}
            {region === 'in' && claims.gstRegistered && <li>All prices include GST.</li>}
          </ul>
        </div>
      </section>

      {site.trialOpen ? (
      <section className={s.sec} aria-labelledby="trial-h">
        <div className={s.wrap}>
          <h2 className={s.h2} id="trial-h">
            How the free trial works
          </h2>
          <ol className={s.steps3}>
            <li>
              <span className={s.stepDot} aria-hidden="true">
                1
              </span>
              <b>Try everything</b>
              <span>Free for {TRIAL_LENGTH} with up to 15 clients. No card.</span>
            </li>
            <li>
              <span className={s.stepDot} aria-hidden="true">
                2
              </span>
              <b>Pick a plan</b>
              <span>Choose Solo, Pro or Studio when you are ready.</span>
            </li>
            <li>
              <span className={s.stepDot} aria-hidden="true">
                3
              </span>
              <b>Or stay free</b>
              <span>After {TRIAL_LENGTH}, stay free with up to 5. Your clients&apos; history is kept.</span>
            </li>
          </ol>
        </div>
      </section>
      ) : null}

      <section className={s.sec} aria-labelledby="deliv-h">
        <div className={s.wrap}>
          <h2 className={s.h3} id="deliv-h">
            Delivery
          </h2>
          <p className={s.sub}>
            Sovafit is a digital service. Nothing is shipped: access starts right after sign-up or approval.
          </p>
        </div>
      </section>

      <section className={s.sec} aria-labelledby="inc-h">
        <div className={`${s.wrap} ${s.incGrid}`}>
          <div className={s.head}>
            <h2 className={s.h2} id="inc-h">
              What&apos;s included
            </h2>
            <p className={s.sub}>Every coaching feature on every plan.</p>
          </div>
          <div className={s.checkCols}>
            <div>
              <h3>Your coach website</h3>
              <ul className={s.checks}>
                {COACH.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Your clients&apos; app</h3>
              <ul className={s.checks}>
                {CLIENT.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className={s.sec} id="questions">
        <div className={`${s.wrap} ${s.faqGrid}`}>
          <div className={s.faqHead}>
            <h2 className={s.h2}>Billing questions</h2>
            <p>
              Something else?{' '}
              <a className={s.link} href={href('/contact')}>
                Send us a message
              </a>
            </p>
          </div>
          <div className={s.faqList}>
            <Q q="What counts as an active client?">
              A client who has accepted your invite. A pending invite holds a seat until it is accepted or you cancel it.
              Clients you remove no longer count.
            </Q>
            {site.trialOpen ? (
            <Q q="What happens when my trial ends?">
              You move to the Free plan, which covers 5 clients. If you have more than 5, you choose who stays active.
              Nothing is deleted, and we never asked for a card, so nothing is charged.
            </Q>
            ) : null}
            <Q q="What if I go over my plan?">
              You can’t invite more clients until you upgrade or free up a seat. If you move to a smaller plan, you choose
              who stays active and the others are paused. A paused client can’t use the app until you make them active
              again. Nothing is deleted. You just can’t change their programming until they are active again.
            </Q>
            <Q q="Can I change or cancel any time?">
              {claims.checkoutLive
                ? 'Yes. Upgrades start right away. Downgrades and cancellations take effect at the end of the period you have paid for.'
                : (site.trialOpen ? 'Yes. Paid plans aren’t open yet, so there is nothing to cancel: the trial and the Free plan need no card.' : 'Yes. Paid plans aren’t open yet, so there is nothing to cancel.')}
            </Q>
            <Q q="Do my clients pay?">No. The iPhone app (Android coming soon) is free for them.</Q>
            <Q q="How do I pay?">
              {!claims.checkoutLive
                ? (site.trialOpen ? 'Paid plans open soon. Until then, start free: the trial and the Free plan need no card.' : 'Paid plans open soon. Until then, request access: the Free plan needs no card.')
                : `${region === 'in' ? 'By card or UPI AutoPay.' : 'By card.'} Payments are handled by Razorpay. We never see your full card number.${region === 'in' && claims.gstRegistered ? ' Every price includes GST.' : ''}`}
            </Q>
            <Q q="Do you offer gym plans?">
              They are coming soon, for gyms with a team of trainers. Leave your email on the{' '}
              <a className={s.link} href={href('/gyms')}>
                gym plans page
              </a>{' '}
              and we will tell you when they open.
            </Q>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
