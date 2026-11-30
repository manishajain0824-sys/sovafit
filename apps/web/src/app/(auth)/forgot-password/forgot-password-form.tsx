'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Turnstile, type TurnstileHandle } from '@/components/turnstile';
import { Button, ErrorText, TextField } from '@/components/ui';
import { requestPasswordReset, type ForgotPasswordState } from './actions';
import styles from '../sign-in/sign-in.module.css';

export function ForgotPasswordForm({ siteKey }: { siteKey: string | null }) {
  const [state, action, pending] = useActionState<ForgotPasswordState, FormData>(requestPasswordReset, { done: false });
  const [token, setToken] = useState('');
  const turnstile = useRef<TurnstileHandle>(null);
  useEffect(() => {
    if (state.attempt) turnstile.current?.reset();
  }, [state.attempt]);
  if (state.done) {
    return <p role="status" className={styles.notice}>If that email has an account, we&apos;ve sent a link. It can take a minute to arrive.</p>;
  }
  return (
    <form action={action} className={styles.signInForm}>
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      {siteKey ? <Turnstile ref={turnstile} siteKey={siteKey} action="forgot_password" theme="dark" onToken={setToken} /> : null}
      {state.code ? <ErrorText code={state.code} /> : null}
      <Button type="submit" pending={pending} disabled={Boolean(siteKey) && !token} className={styles.submit}>{pending ? 'Sending…' : 'Send link'}</Button>
    </form>
  );
}
