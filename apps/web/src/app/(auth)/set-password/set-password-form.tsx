'use client';

import { useActionState } from 'react';
import { PASSWORD_MIN_LENGTH } from '@caltracker/shared';
import { Button, ErrorText, TextField } from '@/components/ui';
import { setPassword, type SetPasswordState } from './actions';
import styles from '../sign-in/sign-in.module.css';

export function SetPasswordForm() {
  const [state, action, pending] = useActionState<SetPasswordState, FormData>(setPassword, { code: null });
  return (
    <form action={action} className={styles.signInForm}>
      <TextField label="New password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required />
      <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required />
      {state.code ? <ErrorText code={state.code} /> : null}
      {state.code === 'two_step_code_needed' ? (
        <a href="/security/verify?next=%2Fset-password" className={styles.forgot}>Enter your code</a>
      ) : null}
      <Button type="submit" pending={pending} className={styles.submit}>{pending ? 'Saving…' : 'Set password'}</Button>
    </form>
  );
}
