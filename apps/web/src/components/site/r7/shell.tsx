import { Instrument_Sans } from 'next/font/google';
import { headers } from 'next/headers';
import { LOGO_LOCKUP, logoLockupSvg } from '@caltracker/design-tokens';
import { MenuCloser } from '../menu-closer';
import { LOG_IN_URL, type Site } from '../site';
import s from './r7.module.css';
import { THEME_BOOT, ThemeSwitch } from './theme-toggle';

// The public site's frame (r7, 8 Dec 2026): header, page, footer, on every site page. The Light/Dark switch lives in
// the footer's bottom bar and, on phones, in the menu (owner, 8 Dec); the header is logo, nav, Log in and the sign-up button (trial or request-access wording).
const sans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--mk-font-sans',
  display: 'swap',
});

export type SitePage = 'home' | 'features' | 'pricing' | 'gyms' | 'contact' | 'about' | 'signup' | 'terms' | 'privacy' | 'refund';

/** The full S-O-V-A owl lockup (design rules: never the simplified mark at this size). The word follows the text colour. */
function Logo({ uid }: { uid: string }) {
  const l = LOGO_LOCKUP.full;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={l.viewBox}
      role="img"
      aria-label="Sovafit"
      data-logo="lockup"
      dangerouslySetInnerHTML={{ __html: logoLockupSvg({ cut: 'full', mark: '#E8692A', word: 'currentColor', uid: `site-${uid}` }) }}
    />
  );
}

export async function SiteShell({
  site,
  current,
  slim = false,
  children,
}: {
  site: Site;
  current: SitePage;
  /** Sign-up: no nav or trial button in the header, a one-line footer. */
  slim?: boolean;
  children: React.ReactNode;
}) {
  const { href } = site;
  const here = (page: SitePage) => (page === current ? ('page' as const) : undefined);
  // The page's CSP nonce (proxy.ts), so the theme script that runs before paint is allowed.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const nav = (
    <>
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
    </>
  );
  return (
    <div className={`${s.root} ${sans.variable}`} data-follow-device="">
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <a className={s.skip} href="#main">
        Skip to content
      </a>
      <header className={s.top}>
        <div className={`${s.wrap} ${s.topIn}`}>
          <a className={s.logo} href={href('/')} aria-label="Sovafit home">
            <Logo uid="nav" />
          </a>
          {!slim && (
            <nav className={s.nav} aria-label="Main">
              {nav}
            </nav>
          )}
          <div className={s.actions}>
            <a className={`${s.login} ${slim ? s.loginSlim : ''}`} href={LOG_IN_URL}>
              Log in
            </a>
            {!slim && (
              <>
                <a className={`${s.btn} ${s.topBtn}`} href={href('/signup')}>
                  {site.cta}
                </a>
                <details className={s.menu}>
                  <summary className={s.iconBtn} aria-label="Menu">
                    <svg data-icon="open" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                      <path d="M4 7h16M4 12h16M4 17h16" />
                    </svg>
                    <svg data-icon="close" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </summary>
                  <div className={s.menuPanel}>
                    <nav aria-label="Menu">
                      <a href={href('/')} aria-current={here('home')}>
                        Home
                      </a>
                      {nav}
                      <a href={LOG_IN_URL}>Log in</a>
                    </nav>
                    <ThemeSwitch className={`${s.seg} ${s.menuTheme}`} id="theme-menu" />
                  </div>
                </details>
                <MenuCloser />
              </>
            )}
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      {slim ? (
        <footer className={`${s.foot} ${s.footSlim}`} data-foot="">
          <div className={`${s.wrap} ${s.bar}`}>
            <span>© 2026 Sovafit Technologies, New Delhi, India</span>
            <span>support@sovafit.app</span>
            <nav className={s.barLinks} aria-label="Footer">
              <a href={href('/about')}>About</a>
              <a href={href('/contact')}>Contact</a>
              <a href={href('/terms')}>Terms</a>
              <a href={href('/privacy')}>Privacy</a>
              <a href={href('/refund')}>Refund</a>
              <a href={href('/refund#delivery')}>Shipping and delivery</a>
            </nav>
            <ThemeSwitch className={s.seg} id="theme-foot" />
          </div>
        </footer>
      ) : (
        <footer className={s.foot} data-foot="">
          <div className={s.wrap}>
            <div className={s.footGrid}>
              <div className={s.footBrand}>
                <a className={s.logo} href={href('/')} aria-label="Sovafit home">
                  <Logo uid="footer" />
                </a>
                <p>Coaching software for personal trainers who assess first.</p>
              </div>
              <nav className={s.footNav} aria-label="Product">
                <h3>Product</h3>
                <a href={href('/features')}>Features</a>
                <a href={href('/pricing')}>Pricing</a>
                <a href={href('/gyms')}>Gyms</a>
              </nav>
              <nav className={s.footNav} aria-label="Account">
                <h3>Account</h3>
                <a href={href('/signup')}>Sign up</a>
                <a href={LOG_IN_URL}>Log in</a>
                <a href={href('/about')}>About</a>
                <a href={href('/contact')}>Contact</a>
              </nav>
              <nav className={s.footNav} aria-label="Legal">
                <h3>Legal</h3>
                <a href={href('/terms')}>Terms</a>
                <a href={href('/privacy')}>Privacy</a>
                <a href={href('/refund')}>Refund</a>
              <a href={href('/refund#delivery')}>Shipping and delivery</a>
              </nav>
            </div>
            <div className={s.footBar}>
              <span>© 2026 Sovafit Technologies, New Delhi, India</span>
              <span>support@sovafit.app</span>
              <ThemeSwitch className={s.seg} id="theme-foot" />
            </div>
            <p className={s.tm}>
              Demo names and sample data. Apple, iPhone and Apple Health are trademarks of Apple Inc. InBody is a trademark
              of&nbsp;InBody&nbsp;Co.,&nbsp;Ltd.
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}
