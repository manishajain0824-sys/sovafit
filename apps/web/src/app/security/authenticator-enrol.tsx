'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, TextField } from '@/components/ui';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { finishAuthenticatorSetup } from './actions';
import styles from './security.module.css';

type Enrolment = { factorId: string; qrCode: string; secret: string } | { factorId: string; existing: true };

/** "JBSWY3DPEHPK3PXP" → "JBSW Y3DP EHPK 3PXP": easier to type into an app. */
const grouped = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();

/**
 * SEC2 authenticator app (also Profile › Authenticator app on): QR code plus the key, then the first 6-digit code.
 * Same flow as the admin site's two-step set-up. Runs in the browser so the session cookies update in place (AAL2);
 * then the server approves this authenticator for the coach site.
 */
export function AuthenticatorEnrol({ onDone, onBack, onPending }: { onDone: () => void; onBack?: () => void; /** Tells a pop-up around it when the code is being checked, so it can't be closed mid-save. */ onPending?: (pending: boolean) => void }) {
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  // Before the page is drawn, so Esc or × as "Checking…" shows finds the pop-up busy.
  useLayoutEffect(() => onPending?.(pending), [pending, onPending]);
  // Enrol once per mount (React runs effects twice in development; two enrolments would race).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const supabase = createBrowserSupabase();
      // A set-up that was started but never finished leaves an unverified factor: clear it and start again.
      const listed = await supabase.auth.mfa.listFactors();
      for (const f of listed.data?.all ?? []) {
        if (f.factor_type === 'totp' && f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Sovafit ${Date.now()}` });
      if (enrolled.error) {
        // The account already has an authenticator (a CalTracker admin's, from the admin site): Supabase won't add a
        // second one before a code from the first. That same app can be used here: its code proves it.
        const existing = listed.data?.totp.find((f) => f.status === 'verified');
        if (enrolled.error.code === 'insufficient_aal' && existing) setEnrolment({ factorId: existing.id, existing: true });
        else setError('two_step_setup_failed');
        return;
      }
      setEnrolment({ factorId: enrolled.data.id, qrCode: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrolment) return;
    setPending(true);
    setError(null);
    try {
      const supabase = createBrowserSupabase();
      const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolment.factorId, code: code.trim() });
      if (verified.error) {
        setError('two_step_code_wrong');
        setPending(false);
        return;
      }
      const done = await finishAuthenticatorSetup({ factorId: enrolment.factorId });
      if (!done.ok) {
        setError(done.code);
        setPending(false);
        return;
      }
      onDone();
    } catch {
      setError('server_error');
      setPending(false);
    }
  }

  return (
    // Posts, never GETs: a plain browser submit must not put the code in the address (it only shows after a click, so
    // the page script is already running; this is insurance).
    <form className={styles.form} method="post" onSubmit={(e) => void onSubmit(e)}>
      {enrolment && 'existing' in enrolment ? (
        <p className={styles.lead}>You already have an authenticator app on this account (from the admin site). Enter its 6-digit code to use it here too.</p>
      ) : enrolment ? (
        <>
          <div className={styles.qrBox}>
            {/* Supabase returns the QR code as an SVG data URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={enrolment.qrCode} alt="QR code for your authenticator app" className={styles.qr} />
          </div>
          <p className={styles.secret} data-ph-block="">
            Can&apos;t scan? Key:
            <code data-testid="totp-secret">{grouped(enrolment.secret)}</code>
          </p>
        </>
      ) : (
        <p className={styles.lead} role="status">{error ? '' : 'Getting your code ready…'}</p>
      )}
      <TextField
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder="000000"
        required
        className={styles.codeInput}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
      />
      {error ? <ErrorText code={error} /> : null}
      <Button type="submit" pending={pending} disabled={!enrolment} className={styles.full}>
        {pending ? 'Checking…' : 'Verify'}
      </Button>
      {onBack ? (
        <div className={styles.links}>
          <button type="button" className={styles.link} onClick={onBack}>Back</button>
        </div>
      ) : null}
    </form>
  );
}
