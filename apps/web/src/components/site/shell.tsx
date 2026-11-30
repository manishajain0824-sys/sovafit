import { Instrument_Sans } from 'next/font/google';
import { LOGO_LOCKUP, logoLockupSvg } from '@caltracker/design-tokens';
import { cx } from './cx';
import { MenuCloser } from './menu-closer';
import { LOG_IN_URL, type Site } from './site';

// The public site's frame: nav, page, footer, from the approved mockup. The site's own type (Instrument Sans) is set
// here, on the wrapper, so the coach site never loads it.
const sans = Instrument_Sans({
  subsets: ['latin'],
  // Four static weights, as the approved mockup loaded them: its 650 headings draw at 700.
  weight: ['400', '500', '600', '700'],
  variable: '--mk-font-sans',
  display: 'swap',
});

export type SitePage =
  | 'home'
  | 'features'
  | 'pricing'
  | 'gyms'
  | 'contact'
  | 'signup'
  | 'terms'
  | 'privacy'
  | 'refund';

/** The Sova owl + "sovafit" lockup: the full S-O-V-A owl of the iPhone app icon (PO 2026-11-29: the same logo
 *  everywhere), from the shared geometry. Light copper owl, ivory word, on the site's dark green. `uid` keeps the
 *  owl's mask ids unique (nav and footer both draw it). */
function Logo({ uid }: { uid: string }) {
  const l = LOGO_LOCKUP.full;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={l.viewBox}
      role="img"
      aria-label="Sovafit"
      data-logo="lockup"
      dangerouslySetInnerHTML={{ __html: logoLockupSvg({ cut: 'full', mark: '#DDA683', word: '#F3EDE4', uid: `site-${uid}` }) }}
    />
  );
}

export function SiteShell({
  site,
  current,
  children,
}: {
  site: Site;
  current: SitePage;
  children: React.ReactNode;
}) {
  const { href } = site;
  const here = (page: SitePage) =>
    page === current ? ('page' as const) : undefined;
  return (
    <div className={`${cx('root')} ${sans.variable}`}>
      <header className={cx('nav')}>
        <div className={cx('wrap')}>
          <a className={cx('logo')} href={href('/')} aria-label="Sovafit home">
            <Logo uid="nav" />
          </a>
          <nav className={cx('links')} aria-label="Main">
            <a href={href('/features')} aria-current={here('features')}>
              Features
            </a>
            <a href={href('/pricing')} aria-current={here('pricing')}>
              Pricing
            </a>
            <a href={href('/gyms')} aria-current={here('gyms')}>
              Gyms
            </a>
          </nav>
          <a className={cx('login')} href={LOG_IN_URL}>
            Log in
          </a>
          <a className={cx('btn sm')} href={href('/signup')}>
            Start free trial
          </a>
          <details className={cx('menu')}>
            <summary aria-label="Menu">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </summary>
            <nav aria-label="Menu">
              <a href={href('/')} aria-current={here('home')}>
                Home
              </a>
              <a href={href('/features')} aria-current={here('features')}>
                Features
              </a>
              <a href={href('/pricing')} aria-current={here('pricing')}>
                Pricing
              </a>
              <a href={href('/gyms')} aria-current={here('gyms')}>
                Gyms
              </a>
              <a href={href('/contact')} aria-current={here('contact')}>
                Contact
              </a>
              <a href={LOG_IN_URL}>Log in</a>
            </nav>
          </details>
          <MenuCloser />
        </div>
      </header>
      <main>{children}</main>
      <footer className={cx('foot')} data-foot="">
        <div className={cx('wrap')}>
          <div className={cx('row')}>
            <a
              className={cx('logo')}
              href={href('/')}
              aria-label="Sovafit home"
            >
              <Logo uid="footer" />
            </a>
            <nav aria-label="Footer">
              <a href={href('/features')}>Features</a>
              <a href={href('/pricing')}>Pricing</a>
              <a href={href('/gyms')}>Gyms</a>
              <a href={href('/contact')}>Contact</a>
              <a href={LOG_IN_URL}>Log in</a>
              <a href={href('/terms')}>Terms</a>
              <a href={href('/privacy')}>Privacy</a>
              <a href={href('/refund')}>Refund</a>
            </nav>
          </div>
          <div className={cx('base')}>
            <p>Coaching software for personal trainers. © 2026 Sovafit</p>
            <p>support@sovafit.app</p>
          </div>
          <p className={cx('tm')}>
            Apple, iPhone and Apple Health are trademarks of Apple Inc. InBody is
            a trademark of InBody Co., Ltd. YouTube is a trademark of Google LLC.
          </p>
        </div>
      </footer>
    </div>
  );
}
