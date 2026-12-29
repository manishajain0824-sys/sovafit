'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { SignOutForm } from '@/components/sign-out/sign-out-form';
import { AuthShell, Button, ErrorText, TextField } from '@/components/ui';
import { confirmRecoveryCodes, createRecoveryCodes, sendSetupEmailCode, verifySetupEmailCode } from '../actions';
import { AuthenticatorEnrol } from '../authenticator-enrol';
import { addPasskey, passkeysSupported } from '../passkey-client';
import { RecoveryCodesPanel } from '../recovery-codes-panel';
import { digitsOnly, fieldValue } from '../verify/verify-code';
import { useHydrated } from '@/lib/use-hydrated';
import styles from '../security.module.css';

type Step = 'email' | 'pick' | 'authenticator' | 'codes';

const FaceIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="M9 9v1M15 9v1M12 9v4h-1M9.5 16a3.5 3.5 0 0 0 5 0" />
  </svg>
);
const PhoneIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="7" y="3" width="10" height="18" rx="2" />
    <path d="M11 18h2" />
  </svg>
);
const Chevron = () => (
  <svg className={styles.chevron} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

const noSubscribe = () => () => undefined;

const TITLES: Record<Step, { title: string; note: string }> = {
  email: { title: 'Check it’s you', note: 'First, a code to your email.' },
  pick: { title: 'Secure your account', note: 'Pick one. Takes a minute.' },
  authenticator: { title: 'Authenticator app', note: 'Scan, then enter the code.' },
  codes: { title: 'Recovery codes', note: 'Each works once. Keep them safe.' },
};

export function SetupFlow({ initialStep, email, next, recovery, userId }: { userId: string; initialStep: Step; email: string; next: string; recovery: boolean }) {
  const [step, setStep] = useState<Step>(initialStep);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  // Server render and first paint assume yes; the browser answers for itself.
  const canPasskey = useSyncExternalStore(noSubscribe, passkeysSupported, () => true);
  const codesAsked = useRef(false);

  // Entering the codes step makes a fresh set (a reload makes another; only the last set works).
  useEffect(() => {
    if (step !== 'codes' || codesAsked.current) return;
    codesAsked.current = true;
    void createRecoveryCodes()
      .then((r) => (r.ok ? setCodes(r.codes) : setError(r.code)))
      .catch(() => setError('server_error'));
  }, [step]);

  async function passkey() {
    setPending(true);
    setError(null);
    try {
      const r = await addPasskey();
      if (r.ok) setStep('codes');
      else if (!('cancelled' in r && r.cancelled)) setError(r.code);
    } catch {
      setError('server_error');
    } finally {
      setPending(false);
    }
  }

  async function saved() {
    setPending(true);
    try {
      const r = await confirmRecoveryCodes({ next });
      if (r.ok) window.location.assign(r.next);
      else {
        setError(r.code);
        setPending(false);
      }
    } catch {
      setError('server_error');
      setPending(false);
    }
  }

  const { title, note } = TITLES[step];
  const emailStep = step === 'email' ? <EmailStep userId={userId} email={email} onDone={() => setStep('pick')} /> : null;
  return (
    <AuthShell title={title} note={recovery && step === 'pick' ? 'You used a recovery code. Set up a new way to sign in.' : note}>
      {emailStep}
      {step === 'pick' ? (
        <div className={styles.form}>
          <ul className={styles.methods}>
            <li>
              <button type="button" className={`${styles.method} ${styles.methodRecommended}`} onClick={() => void passkey()} disabled={pending || !canPasskey}>
                <span className={styles.methodIcon}><FaceIcon /></span>
                <span className={styles.methodText}>
                  <span className={styles.methodName}>Face ID / Touch ID</span>
                  <span className={styles.badge}>Recommended</span>
                  <span className={styles.methodSub}>{canPasskey ? (pending ? 'Waiting for your device…' : 'Passkey') : 'This browser can’t make passkeys'}</span>
                </span>
                <Chevron />
              </button>
            </li>
            <li>
              <button type="button" className={styles.method} onClick={() => { setError(null); setStep('authenticator'); }} disabled={pending}>
                <span className={styles.methodIcon}><PhoneIcon /></span>
                <span className={styles.methodText}>
                  <span className={styles.methodName}>Authenticator app</span>
                  <span className={styles.methodSub}>6-digit code</span>
                </span>
                <Chevron />
              </button>
            </li>
          </ul>
          {error ? <ErrorText code={error} /> : null}
          <SignOutForm userId={userId} className={styles.links}>
            <button type="submit" className={styles.link}>Sign out</button>
          </SignOutForm>
        </div>
      ) : null}
      {step === 'authenticator' ? <AuthenticatorEnrol onDone={() => setStep('codes')} onBack={() => setStep('pick')} /> : null}
      {step === 'codes' ? (
        codes ? (
          <>
            <RecoveryCodesPanel codes={codes} email={email} onSaved={() => void saved()} pending={pending} />
            {error ? <ErrorText code={error} /> : null}
          </>
        ) : error ? (
          <ErrorText code={error} />
        ) : (
          <p className={styles.lead} role="status">Making your codes…</p>
        )
      ) : null}
    </AuthShell>
  );
}

/** Before the first set-up: a one-time code sent to the account's email (Supabase email OTP). */
function EmailStep({ userId, email, onDone }: { userId: string; email: string; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();

  async function send() {
    setPending(true);
    setError(null);
    try {
      const r = await sendSetupEmailCode();
      if (r.ok) setSent(true);
      else setError(r.code);
    } catch {
      setError('server_error');
    } finally {
      setPending(false);
    }
  }

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // What the field shows: a code typed before React took over isn't in state.
    const typed = digitsOnly(fieldValue(e.currentTarget, 'email-code') ?? '') || code;
    if (!typed) return;
    setPending(true);
    setError(null);
    try {
      const r = await verifySetupEmailCode({ code: typed });
      if (r.ok) onDone();
      else {
        setError(r.code);
        setCode('');
      }
    } catch {
      setError('server_error');
    } finally {
      setPending(false);
    }
  }

  return sent ? (
    // Posts, never GETs (a submit before the script loads must not put the code in the address); Continue waits for it.
    <form className={styles.form} method="post" onSubmit={(e) => void verify(e)} data-hydrated={hydrated ? '' : undefined}>
      <p className={styles.lead}>We sent a code to <strong data-ph-block="">{email}</strong>. It can take a minute to arrive.</p>
      <TextField
        label="Code from the email"
        name="email-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={10}
        required
        autoFocus
        className={styles.codeInput}
        value={code}
        onChange={(e) => setCode(digitsOnly(e.target.value))}
      />
      {error ? <ErrorText code={error} /> : null}
      <Button type="submit" pending={pending} disabled={!hydrated} nativeDisabled={!hydrated} className={styles.full}>{pending ? 'Checking…' : 'Continue'}</Button>
      <div className={styles.links}>
        <button type="button" className={styles.link} onClick={() => void send()} disabled={pending}>Send a new code</button>
      </div>
    </form>
  ) : (
    <div className={styles.form}>
      <p className={styles.lead}>Before you set up two-step sign-in, we check it’s really you with a code sent to <strong data-ph-block="">{email}</strong>.</p>
      {error ? <ErrorText code={error} /> : null}
      <Button type="button" onClick={() => void send()} pending={pending} className={styles.full}>{pending ? 'Sending…' : 'Email me a code'}</Button>
      <SignOutForm userId={userId} className={styles.links}>
        <button type="submit" className={styles.link}>Sign out</button>
      </SignOutForm>
    </div>
  );
}

