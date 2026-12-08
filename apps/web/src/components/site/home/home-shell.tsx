import { Instrument_Sans } from 'next/font/google';
import { headers } from 'next/headers';
import { LOGO_LOCKUP, logoLockupSvg } from '@caltracker/design-tokens';
import { MenuCloser } from '../menu-closer';
import { LOG_IN_URL, type Site } from '../site';
import s from './home.module.css';
import { THEME_BOOT, ThemeToggle } from './theme-toggle';

// The home page's frame (r7): header with the Light/Dark switch, page, footer. The other site pages keep SiteShell
// until they are redesigned in this look.
const sans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--mk-font-sans',
  display: 'swap',
});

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
      dangerouslySetInnerHTML={{ __html: logoLockupSvg({ cut: 'full', mark: '#E8692A', word: 'currentColor', uid: `home-${uid}` }) }}
    />
  );
}

export async function HomeShell({ site, children }: { site: Site; children: React.ReactNode }) {
  const { href } = site;
  // The page's CSP nonce (proxy.ts), so the theme script that runs before paint is allowed.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <div className={`${s.root} ${sans.variable}`}>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <a className={s.skip} href="#main">
        Skip to content
      </a>
      <header className={s.top}>
        <div className={`${s.wrap} ${s.topIn}`}>
          <a className={s.logo} href={href('/')} aria-label="Sovafit home">
            <Logo uid="nav" />
          </a>
          <nav className={s.nav} aria-label="Main">
            <a href={href('/features')}>Features</a>
            <a href={href('/pricing')}>Pricing</a>
            <a href={href('/gyms')}>Gyms</a>
            <a href={href('/contact')}>Contact</a>
          </nav>
          <div className={s.actions}>
            <ThemeToggle className={s.iconBtn} />
            <a className={s.login} href={LOG_IN_URL}>
              Log in
            </a>
            <a className={`${s.btn} ${s.topBtn}`} href={href('/signup')}>
              Start free trial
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
              <nav className={s.menuPanel} aria-label="Menu">
                <a href={href('/features')}>Features</a>
                <a href={href('/pricing')}>Pricing</a>
                <a href={href('/gyms')}>Gyms</a>
                <a href={href('/contact')}>Contact</a>
                <a href={LOG_IN_URL}>Log in</a>
              </nav>
            </details>
            <MenuCloser />
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className={s.foot}>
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
              <a href={href('/contact')}>Contact</a>
            </nav>
            <nav className={s.footNav} aria-label="Legal">
              <h3>Legal</h3>
              <a href={href('/terms')}>Terms</a>
              <a href={href('/privacy')}>Privacy</a>
              <a href={href('/refund')}>Refund</a>
            </nav>
          </div>
          <div className={s.legal}>
            <span>© 2026 Sovafit</span>
            <span>support@sovafit.app</span>
          </div>
          <p className={s.tm}>
            Demo names and sample data. Apple, iPhone and Apple Health are trademarks of Apple Inc. InBody is a trademark
            of InBody Co., Ltd.
          </p>
        </div>
      </footer>
    </div>
  );
}
