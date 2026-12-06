'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/analytics/client';

/**
 * Last resort: the root layout itself crashed, so nothing of the normal page (fonts, theme, styles) can be trusted.
 * Plain, self-contained markup in the dark theme the site defaults to. Reported like any other crash (only when
 * PostHog already runs on this page and the coach shares usage statistics).
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, 'page:boundary');
  }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#171717', color: '#F3E9DE', fontFamily: 'system-ui, sans-serif' }}>
        <main style={{ maxWidth: '28rem', padding: '24px 16px' }}>
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 12px' }}>Sovafit hit a problem</h1>
          <p style={{ margin: '0 0 20px', opacity: 0.8 }}>Something went wrong. Please try again.</p>
          <button
            type="button"
            onClick={reset}
            style={{ font: 'inherit', fontWeight: 600, padding: '10px 18px', borderRadius: 10, border: 0, background: '#B8734F', color: '#171717', cursor: 'pointer' }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
