'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Turnstile, type TurnstileHandle } from '@/components/turnstile';
import { Button, ErrorText, TextField } from '@/components/ui';
import { signIn, type SignInState } from './actions';
import styles from '../auth.module.css';

export function SignInForm({ siteKey, purpose }: { siteKey: string | null; purpose?: 'two-step-setup' }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { error: null, attempt: 0 });
  const [token, setToken] = useState('');
  const turnstile = useRef<TurnstileHandle>(null);
  // A Turnstile token works once: get a fresh one after every attempt.
  useEffect(() => {
    if (state.attempt > 0) turnstile.current?.reset();
  }, [state.attempt]);
  return (
    <form action={action} className={styles.form}>
      {purpose ? <input type="hidden" name="purpose" value={purpose} /> : null}
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
      {siteKey ? <Turnstile ref={turnstile} siteKey={siteKey} action="admin_sign_in" onToken={setToken} /> : null}
      {state.error ? <ErrorText>{state.error}</ErrorText> : null}
      <Button type="submit" pending={pending} disabled={Boolean(siteKey) && !token} className={styles.submit}>
        {pending ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
