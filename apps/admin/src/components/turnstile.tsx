'use client';

import Script from 'next/script';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { TURNSTILE_FIELD } from '@/lib/turnstile-field';

// Cloudflare Turnstile on the admin sign-in (a copy of apps/web/src/components/turnstile.tsx): runs by itself and asks for a tap only when unsure. The token goes into a hidden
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


export function Turnstile({ siteKey, action, onToken, ref }: { siteKey: string; action: 'admin_sign_in'; onToken?: (token: string) => void; ref?: Ref<TurnstileHandle> }) {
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
      theme: 'light',
      callback: (t: string) => update(t),
      'expired-callback': () => update(''),
      'error-callback': () => update(''),
    });
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [ready, siteKey, action, update]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      update('');
      if (widget.current) window.turnstile?.reset(widget.current);
    },
  }), [update]);

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setReady(true)} />
      <div ref={box} data-turnstile="" style={{ minHeight: 65 }} />
      <input type="hidden" name={TURNSTILE_FIELD} value={token} />
    </>
  );
}
