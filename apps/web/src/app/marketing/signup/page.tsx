import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/shell';
import { SiteForm } from '@/components/site/site-form';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';

export const metadata: Metadata = {
  title: { absolute: 'Request your Sovafit free trial' },
  description:
    'Request your 30-day Sovafit free trial: every feature, up to 15 clients, no card.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  return (
    <SiteShell site={site} current="signup">
      <section className={cx('phead plain dark')}>
        <div className={cx('wrap in signgrid')}>
          <div className={cx('sg-head')}>
            <h1 className={cx('h1')}>Request your 30‑day free trial</h1>
            <p className={cx('lede')}>
              Every feature, up to 15 clients. Sign-up opens soon: send your
              details and we set up your account, usually within one working
              day.
            </p>
          </div>
          <SiteForm
            kind="access"
            siteKey={turnstileSiteKey()}
            country={site.country}
            legal={
              <p className={cx('legal')}>
                By sending this you agree to the{' '}
                <a href={href('/terms')}>Terms</a>,{' '}
                <a href={href('/privacy')}>Privacy Policy</a> and{' '}
                <a href={href('/refund')}>Refund and cancellation policy</a>.
              </p>
            }
          />
          <div className={cx('sg-cards')}>
            <ul className={cx('pts')} style={{ gridTemplateColumns: '1fr' }}>
              <li className={cx('dk')}>
                <b>Once your account is ready</b>Build your first program and
                invite a client to the app.
              </li>
              <li className={cx('dk')}>
                <b>After 30 days</b>You move to the Free plan (5 clients) unless
                you choose a paid one. Nothing is deleted if you change plans.
              </li>
              <li className={cx('dk')}>
                <b>Your clients</b>They get the Sovafit iPhone app free, on
                every plan.
              </li>
            </ul>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>What you get on day one</h2>
            <p className={cx('sub')}>
              The trial is the full product, with nothing held back.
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
                  <rect x="2.5" y="4" width="19" height="13" rx="2" />
                  <path d="M8.5 21h7M12 17v4" />
                </svg>
              </span>
              <b>Your coach website</b>Build workouts and programs, and see your
              client list, from any computer.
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
                  <rect x="6.5" y="2.5" width="11" height="19" rx="2.8" />
                  <path d="M10.5 18.5h3" />
                </svg>
              </span>
              <b>A free app for clients</b>Invite clients by email. They
              download the iPhone app and see today’s workout.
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
                  <path d="M4 5.5h16a1.5 1.5 0 011.5 1.5v9a1.5 1.5 0 01-1.5 1.5H10l-4.5 3.5V17.5H4A1.5 1.5 0 012.5 16V7A1.5 1.5 0 014 5.5z" />
                </svg>
              </span>
              <b>Help from a person</b>Questions about setting up?{' '}
              <a className={cx('tlink')} href={href('/contact')}>
                Send us a message
              </a>{' '}
              and a person replies.
            </li>
          </ul>
        </div>
      </section>
    </SiteShell>
  );
}
