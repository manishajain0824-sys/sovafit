'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Turnstile, type TurnstileHandle } from '@/components/turnstile';
import { submitSiteForm, type SiteFormState } from '@/app/marketing/actions';
import {
  HONEYPOT_FIELD,
  LIMITS,
  SITE_FORM_ACTION,
  type SiteFormField,
  type SiteFormKind,
} from '@/lib/marketing/site-form';
import { cx } from './cx';

// The public site's forms: request access (sign-up page), contact, and gym plans "notify me". Each one sends an email to
// support (app/marketing/actions.ts); nothing is stored. Turnstile checks for a person first, like the coach sign-in.

const INITIAL: SiteFormState = {
  status: 'idle',
  message: '',
  field: null,
  attempt: 0,
};

type Props = {
  kind: SiteFormKind;
  /** TURNSTILE_SITE_KEY, or null when it is not configured (development): then the widget is left out. */
  siteKey: string | null;
  /** The visitor's country from Cloudflare, sent with a request for access. */
  country?: string | null;
  /** Links under the request-access button (Terms, Privacy, Refund). */
  legal?: React.ReactNode;
};

export function SiteForm({ kind, siteKey, country, legal }: Props) {
  const [state, action, pending] = useActionState(submitSiteForm, INITIAL);
  const [token, setToken] = useState('');
  const [waitNote, setWaitNote] = useState(false);
  const turnstile = useRef<TurnstileHandle>(null);
  const form = useRef<HTMLFormElement>(null);
  const statusId = `${kind}-status`;

  // A Turnstile token works once: a fresh check after every attempt. A sent form is emptied.
  useEffect(() => {
    if (state.attempt === 0) return;
    turnstile.current?.reset();
    if (state.status === 'sent') form.current?.reset();
  }, [state.attempt, state.status]);

  const invalid = (field: SiteFormField) =>
    state.status === 'error' && state.field === field
      ? { 'aria-invalid': true, 'aria-describedby': statusId }
      : {};

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    // The check usually finishes on its own before anyone has typed their details; if not, say so instead of failing.
    if (siteKey && !token) {
      e.preventDefault();
      setWaitNote(true);
    } else setWaitNote(false);
  };

  const status =
    waitNote && !token
      ? 'One moment: the security check is still running.'
      : pending
        ? ''
        : state.message;
  const widget = siteKey ? (
    <Turnstile
      ref={turnstile}
      siteKey={siteKey}
      action={SITE_FORM_ACTION[kind]}
      theme="site"
      onToken={setToken}
      appearance={kind === 'gym' ? 'interaction-only' : 'always'}
    />
  ) : null;
  const common = (
    <>
      <input type="hidden" name="kind" value={kind} />
      {/* People never see this field; bots that fill every field do. */}
      <div className={cx('vh')} aria-hidden="true">
        <label>
          Website
          <input
            type="text"
            name={HONEYPOT_FIELD}
            tabIndex={-1}
            autoComplete="off"
          />
        </label>
      </div>
    </>
  );
  const statusLine = (
    <p
      role="status"
      id={statusId}
      className={state.status === 'sent' && !waitNote ? cx('ok') : undefined}
    >
      {status}
    </p>
  );

  if (kind === 'gym') {
    return (
      <form
        ref={form}
        className={cx('notify')}
        aria-label="Get notified about gym plans"
        action={action}
        onSubmit={onSubmit}
      >
        {common}
        <label className={cx('vh')} htmlFor="gym-email">
          Email address
        </label>
        <input
          id="gym-email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          placeholder="you@yourgym.com"
          maxLength={LIMITS.email}
          required
          {...invalid('email')}
        />
        <button className={cx('btn')} type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Get notified'}
        </button>
        {widget && <div className={cx('tslot')}>{widget}</div>}
        {statusLine}
      </form>
    );
  }

  const nameField = (
    <label>
      Your name
      <input
        type="text"
        name="name"
        autoComplete="name"
        autoCapitalize="words"
        maxLength={LIMITS.name}
        required
        {...invalid('name')}
      />
    </label>
  );
  const emailField = (
    <label>
      Email
      <input
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={LIMITS.email}
        required
        {...invalid('email')}
      />
    </label>
  );

  if (kind === 'contact') {
    return (
      <form
        ref={form}
        className={cx('formcard')}
        aria-label="Send us a message"
        action={action}
        onSubmit={onSubmit}
      >
        {common}
        {nameField}
        {emailField}
        <label>
          Message
          <textarea
            name="message"
            maxLength={LIMITS.message}
            required
            {...invalid('message')}
          />
        </label>
        {widget}
        <button className={cx('btn')} type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Send message'}
        </button>
        {statusLine}
      </form>
    );
  }

  return (
    <form
      ref={form}
      className={cx('formcard')}
      aria-label="Request your free trial"
      action={action}
      onSubmit={onSubmit}
    >
      {common}
      {nameField}
      <label>
        Business name
        <input
          type="text"
          name="business"
          autoComplete="organization"
          autoCapitalize="words"
          maxLength={LIMITS.business}
          required
          {...invalid('business')}
        />
      </label>
      {emailField}
      <label>
        <span>
          Anything we should know? <span className={cx('opt')}>Optional</span>
        </span>
        <textarea
          name="message"
          maxLength={LIMITS.message}
          rows={3}
          placeholder="How many clients you coach, where you train"
          {...invalid('message')}
        />
      </label>
      {country ? (
        <p className={cx('where')}>
          Country: <b>{country}</b>, detected automatically.
          <input type="hidden" name="country" value={country} />
        </p>
      ) : (
        <label>
          Country
          <input
            type="text"
            name="country"
            autoComplete="country-name"
            maxLength={LIMITS.country}
          />
        </label>
      )}
      {widget}
      <button className={cx('btn')} type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Request access'}
      </button>
      <p className={cx('nc')}>No card needed</p>
      {statusLine}
      {legal}
    </form>
  );
}
