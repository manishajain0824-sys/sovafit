import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { Who } from '@/components/site/legal-doc';
import { SiteForm } from '@/components/site/site-form';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';

export const metadata: Metadata = {
  title: { absolute: 'Contact Sovafit' },
  description:
    'Talk to the Sovafit team. A person replies, usually within one working day.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  return (
    <SiteShell site={site} current="contact">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Talk to us</h1>
          <p className={cx('lede')}>
            Send a message or email support@sovafit.app. A person reads every
            one and writes back, usually within one working day.
          </p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap cgrid')}>
          <div className={cx('panel')}>
            <h2 className={cx('h3')}>Send a message</h2>
            <SiteForm kind="contact" siteKey={turnstileSiteKey()} />
          </div>
          <div className={cx('panel')}>
            <h2 className={cx('h3')}>Email</h2>{' '}
            <p className={cx('mail')}>support@sovafit.app</p>
            <p>
              <Who field="name" />, <Who field="address" />
            </p>
            <h2 className={cx('h3')} style={{ marginTop: '28px' }}>
              What people write about
            </h2>
            <ul className={cx('topics')}>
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
                <p>
                  <b>More than 50 clients</b>Tell us about your roster and we
                  will set up a plan.
                </p>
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
                    <circle cx="12" cy="7.5" r="3" />
                    <circle cx="5" cy="10" r="2.2" />
                    <circle cx="19" cy="10" r="2.2" />
                    <path d="M6.5 20c.5-3.4 2.6-5.3 5.5-5.3s5 1.9 5.5 5.3M1.8 18.5c.3-2 1.4-3.3 3.2-3.6M22.2 18.5c-.3-2-1.4-3.3-3.2-3.6" />
                  </svg>
                </span>
                <p>
                  <b>Gym plans</b>Ask about plans for a team of trainers, or{' '}
                  <a className={cx('tlink')} href={href('/gyms')}>
                    leave your email
                  </a>
                  .
                </p>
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
                    <circle cx="12" cy="12" r="9" />
                    <path d="M8 12.5l3 3 5-6" />
                  </svg>
                </span>
                <p>
                  <b>Help with your account</b>Use the email you signed up with,
                  so we can find your account.
                </p>
              </li>
            </ul>
            <h2 className={cx('h3')} style={{ marginTop: '32px' }}>
              About Sovafit
            </h2>
            <p className={cx('sub')} style={{ marginTop: '12px' }}>
              Coaching software for personal trainers in the USA and India: a
              website for coaches and a free iPhone app for their clients.
            </p>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
