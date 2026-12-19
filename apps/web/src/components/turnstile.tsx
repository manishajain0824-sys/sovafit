'use client';

import Script from 'next/script';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { siteTurnstileTheme } from '@/lib/coach-security/turnstile-theme';
import { TURNSTILE_FIELD, type TurnstileAction } from '@/lib/coach-security/turnstile-field';

// Cloudflare Turnstile (SEC1): runs by itself and asks for a tap only when unsure. The token goes into a hidden
// `cf-turnstile-response` field of the surrounding form; the server action checks it with Cloudflare. A token works
// once, so the form calls reset() after every attempt.

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type TurnstileHandle = { reset: () => void };


/** `appearance`: 'interaction-only' shows the widget only when Cloudflare needs a tap (the public site's short forms).
 *  `theme`: 'dark' on the espresso signed-out pages (AuthShell), 'light' on the cream public site, 'site': the public
 *  site's own Light/Dark choice (read once when the widget is drawn). */
export function Turnstile({ siteKey, action, onToken, ref, appearance = 'always', theme = 'light' }: { siteKey: string; action: TurnstileAction; onToken?: (token: string) => void; ref?: Ref<TurnstileHandle>; appearance?: 'always' | 'interaction-only'; theme?: 'light' | 'dark' | 'site' }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [token, setToken] = useState('');
  const [ready, setReady] = useState(() => typeof window !== 'undefined' && Boolean(window.turnstile));
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  const update = useCallback((t: string) => {
    setToken(t);
    onTokenRef.current?.(t);
  }, []);

  useEffect(() => {
    if (!ready || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, {
      sitekey: siteKey,
      action,
      size: 'flexible',
      theme: theme === 'site' ? siteTurnstileTheme(document.documentElement.getAttribute('data-sf-theme'), window.matchMedia('(prefers-color-scheme: dark)').matches) : theme,
      appearance,
      callback: (t: string) => update(t),
      'expired-callback': () => update(''),
      'error-callback': () => update(''),
    });
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [ready, siteKey, action, update, appearance, theme]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      update('');
      if (widget.current) window.turnstile?.reset(widget.current);
    },
  }), [update]);

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setReady(true)} />
      <div ref={box} data-turnstile="" style={{ ...(appearance === 'always' ? { minHeight: 65 } : {}), ...(theme === 'site' ? { borderRadius: 12, overflow: 'hidden' } : {}) }} />
      <input type="hidden" name={TURNSTILE_FIELD} value={token} />
    </>
  );
}
