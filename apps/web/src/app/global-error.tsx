'use client';

import { toThemedCssVariables } from '@caltracker/design-tokens';
import { useCrashRecovery } from '@/lib/use-crash-recovery';

// The themed tokens, so the crash screen is painted from the palette (no hand-written colours) and follows the
// computer's Light/Dark setting. The root layout is what normally injects them and it is what crashed here.
const TOKENS_CSS = toThemedCssVariables();

/**
 * Last resort: the root layout itself crashed, so nothing of the normal page (fonts, theme, styles) can be trusted.
 * Plain, self-contained markup painted from the theme tokens (follows the computer's Light/Dark setting). Reported like
 * any other crash (only when PostHog already runs on this page and the coach shares usage statistics).
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { reloading, retry } = useCrashRecovery(error, reset);
  if (reloading) return <html lang="en"><body /></html>;
  return (
    <html lang="en" data-theme="system">
      <head>
        <style dangerouslySetInnerHTML={{ __html: TOKENS_CSS }} />
      </head>
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--ct-bg)', color: 'var(--ct-text)', fontFamily: 'system-ui, sans-serif' }}>
        <main style={{ maxWidth: '28rem', padding: '24px 16px' }}>
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 12px' }}>Sovafit hit a problem</h1>
          <p style={{ margin: '0 0 20px', color: 'var(--ct-text2)' }}>Something went wrong. Please try again.</p>
          <button
            type="button"
            onClick={retry}
            style={{ font: 'inherit', fontWeight: 600, minHeight: 'var(--ct-tap-min)', padding: '10px 18px', borderRadius: 'var(--ct-radius-pill)', border: 0, background: 'var(--ct-primary)', color: 'var(--ct-on-primary)', cursor: 'pointer' }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
