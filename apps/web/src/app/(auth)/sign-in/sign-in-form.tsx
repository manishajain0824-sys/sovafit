'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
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
export function SignInForm({ siteKey, next, initialEmail = '' }: { siteKey: string | null; next: string; initialEmail?: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { code: null, attempt: 0 });
  // Controlled, because React resets a form's uncontrolled fields after its action runs: a wrong password would
  // otherwise wipe the email too. The password is left uncontrolled so it does clear. A new coach arrives from
  // sign-up with their email filled in (?email=).
  const [email, setEmail] = useState(initialEmail);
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
        {passkeyPending ? 'Waiting for passkey…' : 'Sign in with passkey'}
      </Button>
      {passkeyError ? <ErrorText code={passkeyError} /> : null}
      <p className={styles.or} aria-hidden="true"><span>or</span></p>
      <form action={action} className={styles.signInForm}>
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
        {siteKey ? <Turnstile ref={turnstile} siteKey={siteKey} action="sign_in" onToken={setToken} /> : null}
        {state.code ? <ErrorText code={state.code} /> : null}
        <Button type="submit" variant="secondary" pending={pending} disabled={Boolean(siteKey) && !token} className={styles.submit}>
          {pending ? 'Signing in…' : 'Continue'}
        </Button>
      </form>
      <a href="/forgot-password" className={styles.forgot}>Forgot password?</a>
    </div>
  );
}
