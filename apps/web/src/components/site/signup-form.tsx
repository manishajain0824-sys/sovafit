'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Turnstile, type TurnstileHandle } from '@/components/turnstile';
import { finishSignup, startSignup, type SignupState } from '@/app/marketing/signup/actions';
import { SHOWN_FIELD } from '@/lib/agreement-texts';
import { HONEYPOT_FIELD } from '@/lib/marketing/site-form';
import { PASSWORD_MAX_LENGTH, SIGNUP_LIMITS, type SignupField } from '@/lib/marketing/signup';
import { cx } from './cx';

// Coach self sign-up (mockup website-final/signup.html), shown only while billing is switched on. Two steps in one
// card: the details (name, business, email, password, Turnstile), then the 6-digit code from the email. The details
// form stays mounted while the code step shows, so going back keeps what was typed, and the password reaches the
// server again with the code (it is never stored before the account exists).

const INITIAL: SignupState = { step: 'details', signupId: '', email: '', message: '', field: null, attempt: 0 };

type Props = {
  siteKey: string | null;
  /** The visitor's country from Cloudflare (shown, not sent: the server reads the header itself). */
  country: string | null;
  legal: React.ReactNode;
  /** Which texts `legal` names, at which version (shownValue): sent back with the code, to record what was agreed. */
  shown: string;
};

export function SignupForm({ siteKey, country, legal, shown }: Props) {
  // As first shown: a page refreshed in place after an update must not claim a newer text.
  const [firstShown] = useState(shown);
  // The answer shown: whichever action answered last (or nothing after "go back").
  const [current, setCurrent] = useState<SignupState>(INITIAL);
  const detailsTurnstile = useRef<TurnstileHandle>(null);
  const codeTurnstile = useRef<TurnstileHandle>(null);
  // A Turnstile token works once: a fresh check after every attempt. Each answer says which step to show.
  const [started, start, starting] = useActionState(async (prev: SignupState, form: FormData) => {
    const next = await startSignup(prev, form);
    detailsTurnstile.current?.reset();
    setCurrent(next);
    return next;
  }, INITIAL);
  const [, finish, finishing] = useActionState(async (prev: SignupState, form: FormData) => {
    const next = await finishSignup(prev, form);
    codeTurnstile.current?.reset();
    setCurrent(next);
    return next;
  }, INITIAL);
  const step = current.step;
  const [detailsToken, setDetailsToken] = useState('');
  const [codeToken, setCodeToken] = useState('');
  const [waitNote, setWaitNote] = useState(false);
  // Controlled: React resets a form's uncontrolled fields after its action runs, and a refused sign-up must keep them.
  const [password, setPassword] = useState('');
  // Age gate (8 Dec 2026): the "18 or older" box is required, the date of birth optional for coaches.
  const [dob, setDob] = useState('');
  const [adult, setAdult] = useState(false);
  const [fields, setFields] = useState({ name: '', business: '', email: '' });
  const bind = (key: 'name' | 'business' | 'email') => ({ name: key, value: fields[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setFields((f) => ({ ...f, [key]: e.target.value })) });
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  const invalid = (field: SignupField) =>
    current.message && current.field === field ? { 'aria-invalid': true, 'aria-describedby': 'signup-status' } : {};

  const needsToken = (token: string) => (e: React.FormEvent<HTMLFormElement>) => {
    // The browser's time zone, for dates in the emails (read at submit, so the server-rendered page has none).
    const tz = e.currentTarget.elements.namedItem('timezone');
    if (tz instanceof HTMLInputElement) {
      try {
        tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
      } catch {
        tz.value = '';
      }
    }
    if (siteKey && !token) {
      e.preventDefault();
      setWaitNote(true);
    } else setWaitNote(false);
  };
  const statusText = (token: string, pending: boolean) =>
    waitNote && !token ? 'One moment: the security check is still running.' : pending ? '' : current.message;

  const honeypot = (
    <div className={cx('vh')} aria-hidden="true">
      <label>
        Website
        <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );

  return (
    // sgform: placed in the sign-up grid like the Request access form (the grid places `form` children).
    <div className={cx('sgform')}>
      <form
        className={cx('formcard')}
        aria-label="Start your free trial"
        action={start}
        onSubmit={needsToken(detailsToken)}
        hidden={step !== 'details'}
      >
        {honeypot}
        <label>
          Your name
          <input type="text" {...bind('name')} autoComplete="name" autoCapitalize="words" maxLength={SIGNUP_LIMITS.name} required {...invalid('name')} />
        </label>
        <label>
          Business name
          <input type="text" {...bind('business')} autoComplete="organization" autoCapitalize="words" maxLength={SIGNUP_LIMITS.business} required {...invalid('business')} />
        </label>
        <label>
          Email
          <input type="email" {...bind('email')} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={SIGNUP_LIMITS.email} required {...invalid('email')} />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={PASSWORD_MAX_LENGTH}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...invalid('password')}
          />
        </label>
        <label>
          <span>
            Date of birth <span className={cx('opt')}>(optional)</span>
          </span>
          <input type="date" name="dob" autoComplete="bday" min="1900-01-01" value={dob} onChange={(e) => setDob(e.target.value)} {...invalid('dob')} />
        </label>
        <label className={cx('tick')}>
          <input type="checkbox" name="adult" checked={adult} onChange={(e) => setAdult(e.target.checked)} required {...invalid('adult')} />
          <span>I’m 18 or older</span>
        </label>
        <input type="hidden" name="timezone" defaultValue="" />
        {country ? (
          <p className={cx('where')}>
            Country: <b>{country}</b>
          </p>
        ) : null}
        {siteKey && step === 'details' ? <Turnstile ref={detailsTurnstile} siteKey={siteKey} action="sign_up" theme="site" onToken={setDetailsToken} /> : null}
        <button className={cx('btn')} type="submit" disabled={starting}>
          {starting ? 'Sending your code…' : 'Start free trial'}
        </button>
        <p className={cx('nc')}>No card needed</p>
        <p role="status" id={step === 'details' ? 'signup-status' : undefined}>
          {step === 'details' ? statusText(detailsToken, starting) : ''}
        </p>
        {legal}
      </form>

      {step === 'code' ? (
        <form className={cx('formcard')} aria-label="Enter your code" action={finish} onSubmit={needsToken(codeToken)}>
          <h2 className={cx('codehead')}>Check your email</h2>
          <p className={cx('where')}>
            We sent a 6-digit code to <b>{started.email || 'your email'}</b>. It works for 15 minutes.
          </p>
          <input type="hidden" name="signupId" value={started.signupId} />
          <input type="hidden" name="password" value={password} />
          <input type="hidden" name="dob" value={dob} />
          <input type="hidden" name={SHOWN_FIELD} value={firstShown} />
          {adult ? <input type="hidden" name="adult" value="on" /> : null}
          <input type="hidden" name="timezone" defaultValue="" />
          <label>
            Code
            <input
              ref={codeInput}
              className={cx('codein')}
              type="text"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              {...invalid('code')}
            />
          </label>
          {siteKey ? <Turnstile ref={codeTurnstile} siteKey={siteKey} action="sign_up_code" theme="site" onToken={setCodeToken} /> : null}
          <button className={cx('btn')} type="submit" disabled={finishing}>
            {finishing ? 'Creating your account…' : 'Create my account'}
          </button>
          <p role="status" id="signup-status">
            {statusText(codeToken, finishing)}
          </p>
          <p className={cx('legal')}>
            No email? Check your spam folder, or{' '}
            <button type="button" className={cx('linkbtn')} onClick={() => setCurrent({ ...started, step: 'details', message: '', field: null })}>
              go back and send a new code
            </button>
            .
          </p>
        </form>
      ) : null}
    </div>
  );
}
