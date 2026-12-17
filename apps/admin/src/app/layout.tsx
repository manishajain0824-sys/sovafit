import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Playfair_Display } from 'next/font/google';
import { adminTokenCss } from '@/lib/theme';
import { currentTheme } from '@/lib/theme-server';
import './globals.css';

const sans = Bricolage_Grotesque({ subsets: ['latin'], weight: ['500', '700', '800'], variable: '--ct-font-sans' });
// next/font downloads both at build time and serves them from this site.
const serif = Playfair_Display({ subsets: ['latin'], weight: ['700'], variable: '--ct-font-serif' });

export const metadata: Metadata = {
  title: { template: '%s · Sovafit admin', default: 'Sovafit admin' },
  description: 'Sovafit admin',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { colorScheme: 'light dark' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await currentTheme();
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`} data-theme={theme} suppressHydrationWarning>
      <head>
        <style id="ct-tokens">{adminTokenCss()}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
