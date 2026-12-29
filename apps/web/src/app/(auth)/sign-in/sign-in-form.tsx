'use client';

import { useActionState, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { Turnstile, type TurnstileHandle } from '@/components/turnstile';
import { Button, ErrorText, TextField } from '@/components/ui';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { signIn, type SignInState } from './actions';
import styles from './sign-in.module.css';

/**
 * SEC1: "Sign in with passkey" first (it skips both the password and the code), then email + password with the
 * Cloudflare check. The passkey goes straight to Supabase from the browser; the server then runs the method check.
 */
export function SignInForm({ siteKey, next }: { siteKey: string | null; next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { code: null, attempt: 0 });
  // Controlled, because React resets a form's uncontrolled fields after its action runs: a wrong password would
  // otherwise wipe the email too. The password is left uncontrolled so it does clear.
  const [email, setEmail] = useState('');
  const form = useRef<HTMLFormElement>(null);
  // The box can hold an email before this code has started (typed fast, or filled in by the browser). React leaves
  // that text alone while it takes the page over, but the next draw would write our empty value over it and Continue
  // would have nothing to send. So take over what is already there, once, before anything else can draw.
  useLayoutEffect(() => {
    const box = form.current?.elements.namedItem('email');
    if (box instanceof HTMLInputElement && box.value) setEmail(box.value);
  }, []);
  const [passkeyError, setPasskeyError] = useState<ErrorCode | null>(null);
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [token, setToken] = useState('');
  const turnstile = useRef<TurnstileHandle>(null);

  // A Turnstile token works once: get a fresh one after every attempt.
  useEffect(() => {
    if (state.attempt > 0) turnstile.current?.reset();
  }, [state.attempt]);

  async function passkey() {
    setPasskeyPending(true);
    setPasskeyError(null);
    try {
      const { error } = await createBrowserSupabase().auth.signInWithPasskey();
      if (error) {
        const cancelled = (error as { name?: string }).name === 'NotAllowedError' || /cancel|not allowed|abort/i.test(error.message);
        if (!cancelled) setPasskeyError('sign_in_passkey_failed');
        setPasskeyPending(false);
        return;
      }
      window.location.assign(next ? `/security/check?next=${encodeURIComponent(next)}` : '/security/check');
    } catch {
      setPasskeyError('sign_in_passkey_failed');
      setPasskeyPending(false);
    }
  }

  return (
    <div className={styles.signInForm}>
      <Button type="button" onClick={() => void passkey()} pending={passkeyPending} className={styles.submit}>
        {passkeyPending ? 'Waiting for passkey…' : (
          <>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="7.5" cy="15.5" r="4.5" />
              <path d="M10.7 12.3 20 3M16 7l3 3M18.5 4.5 21 7" />
            </svg>
            Sign in with passkey
          </>
        )}
      </Button>
      {passkeyError ? <ErrorText code={passkeyError} /> : null}
      <p className={styles.or} aria-hidden="true"><span>or</span></p>
      <form ref={form} action={action} className={styles.signInForm}>
        <input type="hidden" name="next" value={next} />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username webauthn"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" enterKeyHint="go" required />
        {siteKey ? <Turnstile ref={turnstile} siteKey={siteKey} action="sign_in" theme="dark" onToken={setToken} /> : null}
        {state.code ? <ErrorText code={state.code} /> : null}
        <Button type="submit" variant="secondary" pending={pending} disabled={Boolean(siteKey) && !token} className={styles.submit}>
          {pending ? 'Signing in…' : 'Continue'}
        </Button>
      </form>
      <a href="/forgot-password" className={styles.forgot}>Forgot password?</a>
    </div>
  );
}
