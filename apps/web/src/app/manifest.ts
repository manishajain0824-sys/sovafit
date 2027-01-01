import type { MetadataRoute } from 'next';
import { colors } from '@caltracker/design-tokens';

/**
 * Served as /manifest.webmanifest and linked from every page: "Add to Home Screen" then opens the site like an app, with
 * no browser bars. The addresses are relative, so each host that serves the site (coach., staging, a preview) is its own
 * app. The proxy's matcher (src/proxy.ts) leaves this file and public/app-icons/ alone: they load without a session.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Sovafit',
    short_name: 'Sovafit',
    description: 'Coach dashboard',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // The splash screen while it opens: the coach site starts dark (lib/theme.ts).
    background_color: colors.dark.bg,
    theme_color: colors.dark.bg,
    icons: [
      { src: '/app-icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/app-icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
