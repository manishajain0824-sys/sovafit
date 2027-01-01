import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Caveat, Playfair_Display } from 'next/font/google';
import { cookies } from 'next/headers';
import { toThemedCssVariables } from '@caltracker/design-tokens';
import { DARK_LOOK_COOKIE, DARK_LOOK_ON, darkLookOnFromCookie, darkRefreshCss } from '@/lib/dark-refresh';
import { LOOK_COOKIE, LOOK_ON, lightRefreshCss, lookOnFromCookie } from '@/lib/light-refresh';
import { THEME_COOKIE, appearanceFromCookie, themeChrome } from '@/lib/theme';
import { ChunkReload } from '@/components/chunk-reload';
import './globals.css';

const sans = Bricolage_Grotesque({ subsets: ['latin'], weight: ['500', '700', '800'], variable: '--ct-font-sans' });
// Screen titles and big numbers only (UI rules §1.10).
const serif = Playfair_Display({ subsets: ['latin'], weight: '700', variable: '--ct-font-serif' });
const hand = Caveat({ subsets: ['latin'], weight: '700', variable: '--ct-font-hand' });
// The design tokens as CSS, built once per Worker instead of on every page (CPU per request: Workers free plan).
// The coach site's light and dark refreshes (lib/light-refresh.ts, lib/dark-refresh.ts) follow them: on only under
// <html data-look="refresh">.
const TOKENS_CSS = toThemedCssVariables() + lightRefreshCss() + darkRefreshCss();

// Pages name themselves ("Home", "Maya Patel · Clients"); the template adds the product name to every tab.
export const metadata: Metadata = { title: { template: '%s · Sovafit', default: 'Sovafit' }, description: 'Coach dashboard',
  // iOS Safari turns long digit runs (names like "Week 1794…") into phone links, which breaks hydration.
  formatDetection: { telephone: false },
  // Added to an iPhone / iPad Home Screen it opens without browser bars (with app/manifest.ts). The status bar stays
  // the default, solid one: pages without viewport-fit=cover (sign-in, security) never draw under it.
  appleWebApp: { capable: true, title: 'Sovafit', statusBarStyle: 'default' },
};

/**
 * The appearance this browser saved (Profile › Appearance), or the default: Dark, or Match my device while the light
 * refresh is on for this browser (its ct-look paint hint, lib/light-refresh.ts).
 */
async function savedAppearance() {
  const jar = await cookies();
  return appearanceFromCookie(jar.get(THEME_COOKIE)?.value, jar.get(LOOK_COOKIE)?.value);
}

async function refreshLook() {
  return lookOnFromCookie((await cookies()).get(LOOK_COOKIE)?.value) ? LOOK_ON : undefined;
}

/** The dark refresh's paint hint (ct-look-dark, lib/dark-refresh.ts). */
async function darkRefreshLook() {
  return darkLookOnFromCookie((await cookies()).get(DARK_LOOK_COOKIE)?.value) ? DARK_LOOK_ON : undefined;
}

export async function generateViewport(): Promise<Viewport> {
  return themeChrome(await savedAppearance(), (await refreshLook()) !== undefined, (await darkRefreshLook()) !== undefined);
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Written into the first HTML from the cookie, so the page never flashes the other theme while it loads.
  const appearance = await savedAppearance();
  const look = await refreshLook();
  const lookDark = await darkRefreshLook();
  return (
    // suppressHydrationWarning: the public home page pins Light/Dark on <html> (data-sf-theme) before React loads.
    <html suppressHydrationWarning lang="en" data-theme={appearance} data-look={look} data-look-dark={lookDark} className={`${sans.variable} ${serif.variable} ${hand.variable}`}>
      <head>
        <style id="ct-tokens">{TOKENS_CSS}</style>
      </head>
      <body>
        {/* A tab open across a deploy reloads once if it needs code the new deploy no longer has. */}
        <ChunkReload />
        {children}
      </body>
    </html>
  );
}
