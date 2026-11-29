import { Instrument_Sans } from 'next/font/google';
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

function Logo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-6 -42 351.71 102"
      role="img"
      aria-label="Sovafit"
    >
      <g transform="translate(-27.348 -52.46) scale(0.10223)">
        <path
          d="M511 203 A111 75 0 0 0 511 353 H800 A144 144 0 0 1 944 497 V671.62 A45 45 0 0 1 929.52 704.69 L626.75 984.17 L323.98 704.69 A45 45 0 0 1 309.5 671.62 V440"
          fill="none"
          stroke="#DDA683"
          strokeWidth="84"
          strokeLinejoin="miter"
          strokeMiterlimit="10"
        />
        <path
          d="M508 161 H940 C906 201 875 245 811 245 H508 Z"
          fill="#DDA683"
        />
        <path
          d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
          fill="#DDA683"
        />
        <path
          d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
          transform="matrix(-1 0 0 1 1253.5 0)"
          fill="#DDA683"
        />
        <circle cx="455" cy="600" r="58" fill="#DDA683" />
        <circle cx="798.5" cy="600" r="58" fill="#DDA683" />
        <path d="M576.75 628 H676.75 L626.75 742 Z" fill="#DDA683" />
      </g>
      <g transform="translate(95.455 0)">
        <path
          d="M25.05 8.58125 A11.25 7.875 0 0 0 15 4.25 A11.25 7.875 0 0 0 3.75 12.125 A11.25 7.875 0 0 0 15 20 A11.25 7.875 0 0 1 26.25 27.875 A11.25 7.875 0 0 1 15 35.75 A11.25 7.875 0 0 1 4.95 31.41875"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <circle
          cx="57"
          cy="20"
          r="15.75"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M84 0 H93.18 L102 27.8 L110.82 0 H120 L106.59 40 H97.41 Z"
          fill="#F3EDE4"
        />
        <circle
          cx="144"
          cy="20"
          r="15.75"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M159.75 0 V40"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M177.25 40 V-2.75 A9 9 0 0 1 186.25 -11.75 H194.25"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M171 4.25 H192.25"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M206 0 V40"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <circle cx="206" cy="-11.25" r="4.85" fill="#F3EDE4" />
        <path
          d="M225 -12 V26.75 A9 9 0 0 0 234 35.75 H240"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
        <path
          d="M218.75 4.25 H240"
          fill="none"
          stroke="#F3EDE4"
          strokeWidth="8.5"
          strokeLinecap="butt"
          strokeLinejoin="miter"
        />
      </g>
    </svg>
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
            <Logo />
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
              <Logo />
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
        </div>
      </footer>
    </div>
  );
}
