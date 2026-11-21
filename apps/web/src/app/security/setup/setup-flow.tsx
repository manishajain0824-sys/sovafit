'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { AuthShell, ErrorText } from '@/components/ui';
import { confirmRecoveryCodes, createRecoveryCodes } from '../actions';
import { AuthenticatorEnrol } from '../authenticator-enrol';
import { addPasskey, passkeysSupported } from '../passkey-client';
import { RecoveryCodesPanel } from '../recovery-codes-panel';
import styles from '../security.module.css';

type Step = 'pick' | 'authenticator' | 'codes';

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
  pick: { title: 'Secure your account', note: 'Pick one. Takes a minute.' },
  authenticator: { title: 'Authenticator app', note: 'Scan, then enter the code.' },
  codes: { title: 'Recovery codes', note: 'Each works once. Keep them safe.' },
};

export function SetupFlow({ initialStep, email, next, recovery }: { initialStep: Step; email: string; next: string; recovery: boolean }) {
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
  return (
    <AuthShell title={title} note={recovery && step === 'pick' ? 'You used a recovery code. Set up a new way to sign in.' : note}>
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
          <form action="/auth/sign-out" method="post" className={styles.links}>
            <button type="submit" className={styles.link}>Sign out</button>
          </form>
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
