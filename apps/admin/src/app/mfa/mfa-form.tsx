'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorText, TextField } from '@/components/ui';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { submitMfaCode } from './actions';
import styles from '../auth.module.css';
import { codeToSend, withoutCodeParam } from './mfa-code';

type Enrolment = { factorId: string; qrCode: string; secret: string };

const noSubscribe = () => () => undefined;

/**
 * `factorId` set: the admin already has two-step, so ask for the code. Null: enrol a new authenticator first (QR code
 * plus the key to type in, in the browser), then the first code. Codes are always checked on the server
 * (submitMfaCode: lock-out after 5 wrong ones), which updates the session cookies.
 *
 * Verify stays disabled until React has taken over the page (a plain browser submit would skip the handler), and the
 * form posts as a fallback, so the code never goes into the address. `data-hydrated` marks the form as ready.
 */
export function MfaForm({ factorId }: { factorId: string | null }) {
  const router = useRouter();
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Enrol once per page load (React runs effects twice in development; two enrolments would race).
  const started = useRef(false);
  // False in the server render and while React takes over, true after.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);

  // A code left in the address (a submit from before the script loaded, on an old build) goes, keeping the rest.
  useEffect(() => {
    const clean = withoutCodeParam(window.location.href);
    if (clean) window.history.replaceState(window.history.state, '', clean);
  }, []);

  useEffect(() => {
    if (factorId || started.current) return;
    started.current = true;
    void (async () => {
      const supabase = createBrowserSupabase();
      // A set-up that was started but never finished leaves an unverified factor: clear it and start again.
      const listed = await supabase.auth.mfa.listFactors();
      for (const f of listed.data?.all ?? []) {
        if (f.factor_type === 'totp' && f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (enrolled.error) {
        setError('Could not start two-step set-up. Reload the page to try again.');
        return;
      }
      setEnrolment({ factorId: enrolled.data.id, qrCode: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
  }, [factorId]);

  const activeFactor = factorId ?? enrolment?.factorId ?? null;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const field = e.currentTarget.elements.namedItem('code');
    const typed = codeToSend(field instanceof HTMLInputElement ? field.value : null, code);
    if (!activeFactor || !typed) return;
    setPending(true);
    setError(null);
    const result = await submitMfaCode({ code: typed, factorId: factorId ? null : activeFactor }).catch(() => ({ ok: false as const, error: 'Something went wrong. Please try again.' }));
    if (!result.ok && 'ended' in result && result.ended) {
      // Past the 12 hours: the page offers to sign in again.
      window.location.assign('/mfa?ended=1');
      return;
    }
    if (!result.ok) {
      setPending(false);
      setCode('');
      setError(result.error);
      return;
    }
    router.replace('/overview');
    router.refresh();
  }

  return (
    <form method="post" onSubmit={(e) => void onSubmit(e)} className={styles.form} data-hydrated={hydrated ? '' : undefined}>
      {factorId ? (
        <p className={styles.lead}>Enter the 6-digit code from your authenticator app.</p>
      ) : (
        <>
          <p className={styles.lead}>Admins sign in with a password and a code from an authenticator app. Scan this with the app, then enter the code it shows.</p>
          {enrolment ? (
            <>
              {/* Supabase returns the QR code as an SVG data URL. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enrolment.qrCode} alt="QR code for your authenticator app" className={styles.qr} />
              <p className={styles.secret}>
                Can&apos;t scan? Type this key:
                <code data-testid="totp-secret">{enrolment.secret}</code>
              </p>
            </>
          ) : null}
        </>
      )}
      <TextField
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button type="submit" pending={pending} disabled={!activeFactor || !hydrated} className={styles.submit}>
        {pending ? 'Checking…' : 'Verify'}
      </Button>
    </form>
  );
}
