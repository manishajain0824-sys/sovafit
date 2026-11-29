import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/shell';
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
          <div className={cx('doc')}>
            <h2 id="who-we-are">Who we are</h2>
            <p>
              Sovafit is coaching software for personal trainers, run by a
              business registered in India.
            </p>
            <h2 id="your-account">Your account</h2>
            <p>
              Coaches sign up with a name, business name and email. Keep your
              login private; you are responsible for the clients you invite.
            </p>
            <h2 id="plans-and-the-free-trial">Plans and the free trial</h2>
            <p>
              The trial lasts 30 days and includes every feature. Free for 30
              days with up to 15 clients, no card. After that, stay free with up
              to 5.
            </p>
            <h2 id="payments">Payments</h2>
            <p>
              Paid plans are billed monthly or yearly by secure card payment.
              Prices are shown before you pay.
            </p>
            <h2 id="changing-or-cancelling">Changing or cancelling</h2>
            <p>
              You can cancel any time from Settings. Upgrades start right away;
              downgrades and cancellations take effect at the end of the paid
              period.
            </p>
            <h2 id="your-content-and-your-clients-data">
              Your content and your clients’ data
            </h2>
            <p>
              The programs you write and the data your clients log belong to you
              and them. We use it only to run the service.
            </p>
            <h2 id="acceptable-use">Acceptable use</h2>
            <p>
              Use Sovafit for coaching. Do not misuse the service, try to break
              it, or upload content you have no right to share.
            </p>
            <h2 id="liability">Liability</h2>
            <p>
              Sovafit is a training tool, not medical advice. The limits of our
              liability will be set out in the final terms.
            </p>
            <h2 id="governing-law">Governing law</h2>
            <p>These terms are governed by the laws of India.</p>
            <h2 id="contact">Contact</h2>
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
