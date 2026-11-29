import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit refund and cancellation policy (draft)' },
  description: 'Sovafit refund and cancellation policy (draft).',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <SiteShell site={site} current="refund">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Refund and cancellation policy</h1>
          <p className={cx('draft')}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5M12 16v.5" />
            </svg>
            Draft. To be finalised before launch.
          </p>
          <p className={cx('lede')}>
            This policy will explain how cancelling works and when refunds
            apply. The points below are the intended position and are not final.
          </p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap lgrid')}>
          <div className={cx('doc')}>
            <h2 id="cancelling">Cancelling</h2>
            <p>
              Cancel any time from Settings. Your plan stays active until the
              end of the period you have paid for.
            </p>
            <h2 id="refunds">Refunds</h2>
            <p>
              We do not refund part of a month or year that has already started,
              unless the law requires it.
            </p>
            <h2 id="free-trial">Free trial</h2>
            <p>
              The 30-day trial needs no card, so there is nothing to refund.
            </p>
            <h2 id="changing-plans">Changing plans</h2>
            <p>
              Upgrades start right away. Downgrades take effect at the end of
              the paid period, and nothing is deleted.
            </p>
            <h2 id="how-refunds-are-paid">How refunds are paid</h2>
            <p>
              Where a refund applies, it goes back to the original payment
              method.
            </p>
            <h2 id="contact">Contact</h2>
            <p>Billing questions: support@sovafit.app.</p>
          </div>
          <aside className={cx('toc')} aria-label="On this page">
            <p>On this page</p>
            <ol>
              <li>
                <a href="#cancelling">Cancelling</a>
              </li>
              <li>
                <a href="#refunds">Refunds</a>
              </li>
              <li>
                <a href="#free-trial">Free trial</a>
              </li>
              <li>
                <a href="#changing-plans">Changing plans</a>
              </li>
              <li>
                <a href="#how-refunds-are-paid">How refunds are paid</a>
              </li>
              <li>
                <a href="#contact">Contact</a>
              </li>
            </ol>
          </aside>
        </div>
      </section>
    </SiteShell>
  );
}
