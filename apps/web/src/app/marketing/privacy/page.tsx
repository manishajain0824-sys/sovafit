import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/r7/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit privacy policy (draft)' },
  description: 'Sovafit privacy policy (draft).',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <SiteShell site={site} current="privacy">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>Privacy Policy</h1>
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
            Draft. To be finalised before launch. Last changed 29 November 2026.
          </p>
          <p className={cx('lede')}>
            This policy will explain what data Sovafit collects from coaches and
            their clients, and why. The headings below show what the final
            document will contain.
          </p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap lgrid')}>
          <details className={cx('tocm')}>
            <summary>On this page</summary>
            <ol>
              <li>
                <a href="#who-is-responsible-for-your-data">
                  Who is responsible for your data
                </a>
              </li>
              <li>
                <a href="#what-we-collect">What we collect</a>
              </li>
              <li>
                <a href="#why-we-use-it">Why we use it</a>
              </li>
              <li>
                <a href="#who-we-share-it-with">Who we share it with</a>
              </li>
              <li>
                <a href="#how-long-we-keep-it">How long we keep it</a>
              </li>
              <li>
                <a href="#your-choices-and-rights">Your choices and rights</a>
              </li>
              <li>
                <a href="#children">Children</a>
              </li>
              <li>
                <a href="#changes-to-this-policy">Changes to this policy</a>
              </li>
              <li>
                <a href="#contact">Contact</a>
              </li>
            </ol>
          </details>
          <div className={cx('doc')}>
            <h2 id="who-is-responsible-for-your-data">
              Who is responsible for your data
              <a className={cx('anchor')} href="#who-is-responsible-for-your-data" aria-label="Link to Who is responsible for your data">
                #
              </a>
            </h2>
            <p>
              Sovafit, a business registered in India, is responsible for the
              data described here.
            </p>
            <h2 id="what-we-collect">
              What we collect
              <a className={cx('anchor')} href="#what-we-collect" aria-label="Link to What we collect">
                #
              </a>
            </h2>
            <p>
              Coach account details (name, business name, email), what coaches
              and clients enter such as workouts, logs and body measurements,
              and basic device information. Card details are held by our payment
              provider, not by us.
            </p>
            <h2 id="why-we-use-it">
              Why we use it
              <a className={cx('anchor')} href="#why-we-use-it" aria-label="Link to Why we use it">
                #
              </a>
            </h2>
            <p>
              To run the coach website and the client app, to bill paid plans,
              and to answer support messages.
            </p>
            <h2 id="who-we-share-it-with">
              Who we share it with
              <a className={cx('anchor')} href="#who-we-share-it-with" aria-label="Link to Who we share it with">
                #
              </a>
            </h2>
            <p>
              Only service providers that run the product, such as hosting and
              payments. We do not sell personal data.
            </p>
            <h2 id="how-long-we-keep-it">
              How long we keep it
              <a className={cx('anchor')} href="#how-long-we-keep-it" aria-label="Link to How long we keep it">
                #
              </a>
            </h2>
            <p>
              For as long as the account is open. How long data is kept after an
              account closes will be set out in the final policy.
            </p>
            <h2 id="your-choices-and-rights">
              Your choices and rights
              <a className={cx('anchor')} href="#your-choices-and-rights" aria-label="Link to Your choices and rights">
                #
              </a>
            </h2>
            <p>
              You can ask to see, correct or delete your data by writing to us.
            </p>
            <h2 id="children">
              Children
              <a className={cx('anchor')} href="#children" aria-label="Link to Children">
                #
              </a>
            </h2>
            <p>Sovafit is built for coaches and their adult clients.</p>
            <h2 id="changes-to-this-policy">
              Changes to this policy
              <a className={cx('anchor')} href="#changes-to-this-policy" aria-label="Link to Changes to this policy">
                #
              </a>
            </h2>
            <p>
              If this policy changes in a way that matters, we will tell coaches
              by email before it takes effect.
            </p>
            <h2 id="contact">
              Contact
              <a className={cx('anchor')} href="#contact" aria-label="Link to Contact">
                #
              </a>
            </h2>
            <p>Privacy questions: support@sovafit.app.</p>
          </div>
          <aside className={cx('toc')} aria-label="On this page">
            <p>On this page</p>
            <ol>
              <li>
                <a href="#who-is-responsible-for-your-data">
                  Who is responsible for your data
                </a>
              </li>
              <li>
                <a href="#what-we-collect">What we collect</a>
              </li>
              <li>
                <a href="#why-we-use-it">Why we use it</a>
              </li>
              <li>
                <a href="#who-we-share-it-with">Who we share it with</a>
              </li>
              <li>
                <a href="#how-long-we-keep-it">How long we keep it</a>
              </li>
              <li>
                <a href="#your-choices-and-rights">Your choices and rights</a>
              </li>
              <li>
                <a href="#children">Children</a>
              </li>
              <li>
                <a href="#changes-to-this-policy">Changes to this policy</a>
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
