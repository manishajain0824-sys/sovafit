'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, ErrorText, TextField } from '@/components/ui';
import { finishTwoStepSetup, startTwoStepSetup, type SetupState } from './actions';
import styles from '../auth.module.css';

type Enrolment = { factorId: string; qrCode: string; secret: string };

export function SetupForm() {
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [state, action, pending] = useActionState<SetupState, FormData>(finishTwoStepSetup, { error: null });
  // Start once per page load (React runs effects twice in development).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void startTwoStepSetup()
      .then((r) => (r.ok ? setEnrolment(r) : setStartError(r.error)))
      .catch(() => setStartError('Something went wrong. Reload the page to try again.'));
  }, []);

  const error = state.error ?? startError;

  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="factorId" value={enrolment?.factorId ?? ''} />
      {enrolment ? (
        <>
          <p className={styles.lead}>Scan this with an authenticator app, then enter the code it shows.</p>
          {/* Supabase returns the QR code as an SVG data URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrolment.qrCode} alt="QR code for your authenticator app" className={styles.qr} />
          <p className={styles.secret}>
            Can&apos;t scan? Type this key:
            <code data-testid="totp-secret">{enrolment.secret}</code>
          </p>
        </>
      ) : null}
      <TextField
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button type="submit" pending={pending} disabled={!enrolment} className={styles.submit}>
        {pending ? 'Checking…' : 'Verify'}
      </Button>
    </form>
  );
}
