import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Caveat, Playfair_Display } from 'next/font/google';
import { cookies } from 'next/headers';
import { toThemedCssVariables } from '@caltracker/design-tokens';
import { THEME_COOKIE, appearanceFromCookie, themeChrome } from '@/lib/theme';
import { ChunkReload } from '@/components/chunk-reload';
import './globals.css';

const sans = Bricolage_Grotesque({ subsets: ['latin'], weight: ['500', '700', '800'], variable: '--ct-font-sans' });
// Screen titles and big numbers only (UI rules §1.10).
const serif = Playfair_Display({ subsets: ['latin'], weight: '700', variable: '--ct-font-serif' });
const hand = Caveat({ subsets: ['latin'], weight: '700', variable: '--ct-font-hand' });
// The design tokens as CSS, built once per Worker instead of on every page (CPU per request: Workers free plan).
const TOKENS_CSS = toThemedCssVariables();

// Pages name themselves ("Home", "Maya Patel · Clients"); the template adds the product name to every tab.
export const metadata: Metadata = { title: { template: '%s · Sovafit', default: 'Sovafit' }, description: 'Coach dashboard',
  // iOS Safari turns long digit runs (names like "Week 1794…") into phone links, which breaks hydration.
  formatDetection: { telephone: false },
};

/** The appearance this browser saved (Profile › Appearance), or Dark, the coach site's default. */
async function savedAppearance() {
  return appearanceFromCookie((await cookies()).get(THEME_COOKIE)?.value);
}

export async function generateViewport(): Promise<Viewport> {
  return themeChrome(await savedAppearance());
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Written into the first HTML from the cookie, so the page never flashes the other theme while it loads.
  const appearance = await savedAppearance();
  return (
    <html lang="en" data-theme={appearance} className={`${sans.variable} ${serif.variable} ${hand.variable}`}>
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
