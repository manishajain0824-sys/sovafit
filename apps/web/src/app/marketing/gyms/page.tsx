import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteForm } from '@/components/site/site-form';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps, price } from '@/components/site/site';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit gym plans' },
  description: 'Sovafit gym plans for teams of trainers: coming soon.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href, claims } = site;
  return (
    <SiteShell site={site} current="gyms">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Gym plans are coming soon</h1>
          <p className={cx('lede')}>
            For gyms and studios with a team of trainers. Same features as every
            coach plan, with seats for your trainers.
          </p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('fgrid')}>
            <div>
              <h2 className={cx('h2')}>Hear when they open</h2>
              <p className={cx('sub')} style={{ marginTop: '12px' }}>
                Leave your email and we will tell you when gym plans open. One
                email, no newsletter.
              </p>
            </div>
            <div className={cx('panel')}>
              <h3 className={cx('h3')} style={{ justifyContent: 'flex-start' }}>
                Get notified<span className={cx('soon')}>Coming soon</span>
              </h3>
              <SiteForm kind="gym" siteKey={turnstileSiteKey()} />
              <ul className={cx('ticks gt')}>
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
                  Seats for your trainers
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
                  Room for 100 to 500 clients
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
                  The same free client app
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>Planned prices</h2>
            <p className={cx('sub')}>
              Every coaching feature, plus seats for your trainers and room for
              your members.
            </p>
          </div>
          <div className={cx('plans gplans')}>
            <div className={cx('plan')}>
              <h3>Gym Starter</h3>
              <p className={cx('n')}>4 trainers, 100 clients</p>
              <p className={cx('p')}>
                <span data-p="gym.0">{price(region, 'gym.0')}</span>
                <small>a month</small>
              </p>
              <p className={cx('x')}>
                Everything in coach plans, plus trainer seats
              </p>
            </div>
            <div className={cx('plan')}>
              <h3>Gym Growth</h3>
              <p className={cx('n')}>8 trainers, 250 clients</p>
              <p className={cx('p')}>
                <span data-p="gym.1">{price(region, 'gym.1')}</span>
                <small>a month</small>
              </p>
              <p className={cx('x')}>
                Everything in coach plans, plus trainer seats
              </p>
            </div>
            <div className={cx('plan')}>
              <h3>Gym Pro</h3>
              <p className={cx('n')}>12 trainers, 500 clients</p>
              <p className={cx('p')}>
                <span data-p="gym.2">{price(region, 'gym.2')}</span>
                <small>a month</small>
              </p>
              <p className={cx('x')}>
                Everything in coach plans, plus trainer seats
              </p>
            </div>
          </div>
          <div className={cx('pfoot')}>
            <p>
              {region === 'in' && claims.gstRegistered && (
                <span>All prices include GST. </span>
              )}
              Prices are planned and may change before launch.
            </p>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('close')} style={{ marginTop: '0' }}>
            <div className={cx('photo')} aria-hidden="true" />
            <div>
              <h2 className={cx('h2')}>Coaching on your own today?</h2>
              <p className={cx('sub')}>
                The coach plans are open now, from Free for up to 5 clients to
                Studio for up to 50.
              </p>
            </div>
            <div className={cx('cta')}>
              <a className={cx('btn')} href={href('/pricing')}>
                See coach plans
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
                30-day free trial
              </small>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
