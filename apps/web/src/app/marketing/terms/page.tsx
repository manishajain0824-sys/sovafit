import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/r7/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit terms (draft)' },
  description: 'Sovafit terms of service (draft).',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <SiteShell site={site} current="terms">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Terms</h1>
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
            These terms will cover how coaches use Sovafit. The headings below
            show what the final document will contain.
          </p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap lgrid')}>
          <details className={cx('tocm')}>
            <summary>On this page</summary>
            <ol>
              <li>
                <a href="#who-we-are">Who we are</a>
              </li>
              <li>
                <a href="#your-account">Your account</a>
              </li>
              <li>
                <a href="#plans-and-the-free-trial">Plans and the free trial</a>
              </li>
              <li>
                <a href="#payments">Payments</a>
              </li>
              <li>
                <a href="#delivery">Delivery</a>
              </li>
              <li>
                <a href="#changing-or-cancelling">Changing or cancelling</a>
              </li>
              <li>
                <a href="#your-content-and-your-clients-data">
                  Your content and your clients’ data
                </a>
              </li>
              <li>
                <a href="#acceptable-use">Acceptable use</a>
              </li>
              <li>
                <a href="#liability">Liability</a>
              </li>
              <li>
                <a href="#governing-law">Governing law</a>
              </li>
              <li>
                <a href="#contact">Contact</a>
              </li>
            </ol>
          </details>
          <div className={cx('doc')}>
            <h2 id="who-we-are">
              Who we are
              <a className={cx('anchor')} href="#who-we-are" aria-label="Link to Who we are">
                #
              </a>
            </h2>
            <p>
              Sovafit is coaching software for personal trainers, run by a
              business registered in India.
            </p>
            <h2 id="your-account">
              Your account
              <a className={cx('anchor')} href="#your-account" aria-label="Link to Your account">
                #
              </a>
            </h2>
            <p>
              Coaches sign up with a name, business name and email. Keep your
              login private; you are responsible for the clients you invite.
            </p>
            <h2 id="plans-and-the-free-trial">
              Plans and the free trial
              <a className={cx('anchor')} href="#plans-and-the-free-trial" aria-label="Link to Plans and the free trial">
                #
              </a>
            </h2>
            <p>
              The trial lasts 30 days and includes every feature. Free for 30
              days with up to 15 clients, no card. After that, stay free with up
              to 5.
            </p>
            <h2 id="payments">
              Payments
              <a className={cx('anchor')} href="#payments" aria-label="Link to Payments">
                #
              </a>
            </h2>
            <p>
              Paid plans are billed monthly or yearly by secure card payment.
              Prices are shown before you pay.
            </p>
            <h2 id="delivery">
              Delivery
              <a className={cx('anchor')} href="#delivery" aria-label="Link to Delivery">
                #
              </a>
            </h2>
            <p>
              Sovafit is a digital service. Nothing is shipped: access starts right after sign-up or approval.
            </p>
            <h2 id="changing-or-cancelling">
              Changing or cancelling
              <a className={cx('anchor')} href="#changing-or-cancelling" aria-label="Link to Changing or cancelling">
                #
              </a>
            </h2>
            <p>
              You can cancel any time from Settings. Upgrades start right away;
              downgrades and cancellations take effect at the end of the paid
              period.
            </p>
            <h2 id="your-content-and-your-clients-data">
              Your content and your clients’ data
              <a className={cx('anchor')} href="#your-content-and-your-clients-data" aria-label="Link to Your content and your clients’ data">
                #
              </a>
            </h2>
            <p>
              The programs you write and the data your clients log belong to you
              and them. We use it only to run the service.
            </p>
            <h2 id="acceptable-use">
              Acceptable use
              <a className={cx('anchor')} href="#acceptable-use" aria-label="Link to Acceptable use">
                #
              </a>
            </h2>
            <p>
              Use Sovafit for coaching. Do not misuse the service, try to break
              it, or upload content you have no right to share.
            </p>
            <h2 id="liability">
              Liability
              <a className={cx('anchor')} href="#liability" aria-label="Link to Liability">
                #
              </a>
            </h2>
            <p>
              Sovafit is a training tool, not medical advice. The limits of our
              liability will be set out in the final terms.
            </p>
            <h2 id="governing-law">
              Governing law
              <a className={cx('anchor')} href="#governing-law" aria-label="Link to Governing law">
                #
              </a>
            </h2>
            <p>These terms are governed by the laws of India.</p>
            <h2 id="contact">
              Contact
              <a className={cx('anchor')} href="#contact" aria-label="Link to Contact">
                #
              </a>
            </h2>
            <p>Questions about these terms: support@sovafit.app.</p>
          </div>
          <aside className={cx('toc')} aria-label="On this page">
            <p>On this page</p>
            <ol>
              <li>
                <a href="#who-we-are">Who we are</a>
              </li>
              <li>
                <a href="#your-account">Your account</a>
              </li>
              <li>
                <a href="#plans-and-the-free-trial">Plans and the free trial</a>
              </li>
              <li>
                <a href="#payments">Payments</a>
              </li>
              <li>
                <a href="#changing-or-cancelling">Changing or cancelling</a>
              </li>
              <li>
                <a href="#your-content-and-your-clients-data">
                  Your content and your clients’ data
                </a>
              </li>
              <li>
                <a href="#acceptable-use">Acceptable use</a>
              </li>
              <li>
                <a href="#liability">Liability</a>
              </li>
              <li>
                <a href="#governing-law">Governing law</a>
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
