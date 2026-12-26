'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from 'react';
import {
  SUBSCRIPTION_HREF,
  InviteInput,
  codeForMessage,
  formatFullName,
  formatPlainDay,
  formsForPerson,
  savedItemsPhrase,
  invitePlanError,
  localDateOf,
  localToday,
  type ErrorCode,
  type InvitePlan,
  type IsoDate,
} from '@caltracker/shared';
import { formatShortDay } from '@/components/calendar/format';
import { PendingInvites, type PendingInvite } from '@/components/billing/pending-invites';
import billingStyles from '@/components/billing/billing.module.css';
import { AdaptiveDialog, Button, ButtonLink, ErrorText, notAContact, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { InvitePlanStep, useInvitePlan, type LibraryWorkout, type Program } from './invite-plan-step';
import { failureCode } from '@/lib/action-errors';
import { useBrowserToday } from '@/lib/local-today';
import type { PickerHints } from '@/lib/picker-hints';
import { inviteClient } from './actions';
import { CsvUpload } from './csv-upload';
import { statusView, type StatusView } from './status-copy';
import { StatusChip } from './status-chip';
import styles from './clients.module.css';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import { track } from '@/lib/analytics/client';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';


type FieldError = { field: 'firstName' | 'lastName' | 'email'; code: ErrorCode };
const FIELD_CODES: Record<FieldError['field'], ErrorCode> = {
  firstName: 'invite_first_name_invalid',
  lastName: 'invite_last_name_invalid',
  email: 'invite_email_invalid',
};
const FIELD_MESSAGES: Record<FieldError['field'], string> = {
  firstName: 'Enter a first name (1 to 100 characters).',
  lastName: 'Last name can be at most 100 characters.',
  email: 'Enter a valid email address.',
};


const expiryFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

type Sent = {
  firstName: string;
  email: string;
  expiresAt: string | null;
  /** Step 3 of "Next steps", or null with nothing planned (or when the plan couldn't be kept). */
  planStep: { lead: string; name: string; rest: string } | null;
  planError: ErrorCode | null;
  formsError?: ErrorCode | null;
  assessmentsError?: ErrorCode | null;
  /** Extra word from the send (for example they already train with another coach). */
  note: StatusView | null;
};

/** Sent on window once the invite window has closed (and its step of history is gone). */
/**
 * Something saved under a person's name, offered when the invited name matches (QN11, AS5): a Not linked form the
 * coach filled in, or a finished in-person assessment (`kind: 'assessment'`, `createdAt` its day).
 */
export type SavedForm = { id: string; name: string; personName: string | null; createdAt: string; kind?: 'form' | 'assessment' };

export const INVITE_CLOSED_EVENT = 'caltracker:invite-closed';

/** "+ Invite client" and its window. */
/** Coach billing step 4: seats on the coach's plan. `left` null = nothing is limited (billing not enforced, or comped). */
const NO_LIMIT: InviteSeats = { left: null, limit: null, active: 0, invites: [] };

/**
 * The seats line at the top of the invite window (mockups §6): "3 seats left", or at the limit the block with Upgrade
 * and the pending invites to cancel. Nothing while billing is not enforced.
 */
function SeatsNote({ seats }: { seats: InviteSeats }) {
  if (seats.left === null || seats.limit === null) return null;
  if (seats.left > 0) {
    return (
      <p className={styles.caption} data-ph-safe="">
        {`${seats.left} ${seats.left === 1 ? 'seat' : 'seats'} left on your plan (${seats.limit} clients).`}
      </p>
    );
  }
  const pending = seats.invites.length;
  return (
    <div className={billingStyles.notice} role="status" data-invite-limit="">
      <p data-ph-safe="">
        <strong>{`You've used ${seats.limit} of ${seats.limit} seats.`}</strong>{' '}
        {`${seats.active} ${seats.active === 1 ? 'client' : 'clients'}${pending > 0 ? ` and ${pending} pending ${pending === 1 ? 'invite' : 'invites'}` : ''}. Upgrade or cancel a pending invite to free a seat.`}
      </p>
      <div className={billingStyles.noticeActions}>
        <ButtonLink href={SUBSCRIPTION_HREF} variant="secondary" size="compact" phSafe>
          Upgrade
        </ButtonLink>
      </div>
      <PendingInvites invites={seats.invites} idPrefix="invite-limit" />
    </div>
  );
}

export type InviteSeats = { left: number | null; limit: number | null; active: number; invites: PendingInvite[] };

export function InviteClientButton(props: { coachName: string; library: LibraryWorkout[]; programs: Program[]; hints: PickerHints; savedForms?: SavedForm[]; seats?: InviteSeats }) {
  const [open, setOpen] = useState(false);
  // A fresh window (empty form) each time it opens.
  const [round, setRound] = useState(0);
  // A refresh or shared link with ?sheet=invite opens the window again (UI rules §8.3).
  useSheetOnLoad((id) => {
    if (id !== 'invite') return false;
    setRound((r) => r + 1);
    setOpen(true);
    return true;
  });
  return (
    <>
      {/* The page's one copper button (UI rules §2.1). On a phone it reads "+ Invite". */}
      <Button
        variant="big"
        className={styles.inviteButton}
        aria-label="Invite client"
        data-ph-capture-attribute-label="invite_open"
        data-ph-safe=""
        onClick={() => {
          setRound((r) => r + 1);
          setOpen(true);
        }}
      >
        + Invite<span className={styles.inviteWord}> client</span>
      </Button>
      {open ? (
        <InviteDialog
          key={round}
          {...props}
          onClose={() => {
            setOpen(false);
            // The window's step of history is gone by now; the list may switch to Invited (client-directory.tsx).
            setTimeout(() => window.dispatchEvent(new Event(INVITE_CLOSED_EVENT)), 0);
          }}
        />
      ) : null}
    </>
  );
}

function InviteDialog({
  coachName,
  library,
  programs,
  hints,
  savedForms = [],
  seats = NO_LIMIT,
  onClose,
}: {
  coachName: string;
  library: LibraryWorkout[];
  programs: Program[];
  hints: PickerHints;
  savedForms?: SavedForm[];
  seats?: InviteSeats;
  onClose: () => void;
}) {
  const full = seats.left === 0;
  const ref = useRef<AdaptiveDialogHandle>(null);
  const formId = useId();
  const completeInvite = useAnalyticsTask('invite_client');
  const browserToday = useBrowserToday();
  const today = browserToday ?? localToday();
  const [tab, setTab] = useState<'one' | 'csv'>('one');
  const [sent, setSent] = useState<Sent | null>(null);
  const [form, setForm] = useState(0); // bumps to clear the form for "Invite another"
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);

  // The Sent view is much shorter than the form, so start it at the top (its tick and title). Also for "Invite another".
  useEffect(() => {
    document.querySelector('[data-invite-body]')?.parentElement?.scrollTo({ top: 0 });
  }, [sent]);

  const close = () => ref.current?.requestClose();
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="invite"
      title={sent ? `Invite sent to ${sent.firstName}` : 'Invite a client'}
      titleSafe={!sent}
      onClose={onClose}
      dirty={!sent && dirty}
      busy={pending}
      fullScreenOnPhone={!sent}
      footer={
        sent ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setSent(null);
                setDirty(false);
                setForm((f) => f + 1);
              }}
            >
              Invite another
            </Button>
            {/* The form is gone, so focus moves to Done (the window stays open until the coach is finished). */}
            <Button autoFocus onClick={() => void ref.current?.close()}>Done</Button>
          </>
        ) : tab === 'one' ? (
          <>
            <Button variant="secondary" onClick={close} disabled={pending} data-ph-capture-attribute-label="invite_cancel" data-ph-safe="">Cancel</Button>
            <Button type="submit" form={formId} pending={pending} disabled={full} disabledReason={full ? 'No seats left on your plan' : undefined} data-ph-capture-attribute-label="invite_send" data-ph-safe="">{pending ? 'Sending…' : 'Send invite'}</Button>
          </>
        ) : undefined
      }
    >
      <div data-invite-body="" className={styles.inviteBody}>
        {sent ? (
          <SentView sent={sent} />
        ) : (
          <>
            <SeatsNote seats={seats} />
            <div role="tablist" aria-label="How many" className={styles.segmented}>
              {(['one', 'csv'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  id={`invite-tab-${t}`}
                  aria-selected={tab === t}
                  aria-controls={`invite-panel-${t}`}
                  className={styles.segment}
                  data-ph-capture-attribute-label={t === 'csv' ? 'invite_csv_open' : 'invite_one_open'}
                  data-ph-safe=""
                  onClick={() => setTab(t)}
                >
                  {t === 'one' ? 'One client' : 'Many (CSV)'}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="invite-panel-one" aria-labelledby="invite-tab-one" hidden={tab !== 'one'} className={styles.tabPanel}>
              {full ? null : <OneClientForm
                key={form}
                formId={formId}
                today={today}
                coachName={coachName}
                library={library}
                programs={programs}
                hints={hints}
                savedForms={savedForms}
                onDirty={setDirty}
                onPending={setPending}
                onSent={(s) => {
                  completeInvite();
                  track('invite_sent');
                  setSent(s);
                }}
              />}
            </div>
            <div role="tabpanel" id="invite-panel-csv" aria-labelledby="invite-tab-csv" hidden={tab !== 'csv'} className={styles.tabPanel}>
              <CsvUpload seatsLeft={seats.left} />
            </div>
          </>
        )}
      </div>
    </AdaptiveDialog>
  );
}

function OneClientForm({
  formId,
  today,
  coachName,
  library,
  programs,
  hints,
  savedForms,
  onDirty,
  onPending,
  onSent,
}: {
  formId: string;
  savedForms: SavedForm[];
  onDirty: (dirty: boolean) => void;
  onPending: (pending: boolean) => void;
  today: IsoDate;
  coachName: string;
  library: LibraryWorkout[];
  programs: Program[];
  hints: PickerHints;
  onSent: (sent: Sent) => void;
}) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  // Saved forms for this person (QN11), ticked by default; unticking keeps one in Assessments › Forms › Filled.
  const matches = formsForPerson(savedForms, firstName, lastName);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [result, setResult] = useState<StatusView | null>(null);
  // Not the transition's own pending: that lasts until the list has refreshed, after the reason it wasn't sent shows.
  const [pending, setSending] = useState(false);
  const [, startTransition] = useTransition();

  const planState = useInvitePlan({ today, programs, hints });
  const { kind, program } = planState;
  // Something typed or picked: closing asks "Discard changes?" first.
  const dirty = firstName !== '' || lastName !== '' || email !== '' || kind !== 'none';
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // Before the page is drawn, so Esc or × right then finds the window busy.
  useLayoutEffect(() => {
    onPending(pending);
    // Sent: the form goes away while still marked busy. Without this, × and Esc stay dead on "Invite sent".
    return () => onPending(false);
  }, [pending, onPending]);

  const nameOf = (id: string | null) => library.find((w) => w.id === id)?.name ?? '';

  function planStep(plan: InvitePlan): Sent['planStep'] {
    if (plan.kind === 'program' && program) return { lead: 'Their', name: program.name, rest: ` program begins ${formatShortDay(plan.startOn)}` };
    if (plan.kind === 'workouts') {
      const first = plan.items[0]!;
      const more = plan.items.length - 1;
      return { lead: '', name: nameOf(first.workoutId), rest: ` is on their calendar for ${formatShortDay(first.on)}${more > 0 ? ` (and ${more} more)` : ''}` };
    }
    return null;
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    const parsed = InviteInput.safeParse({ firstName, lastName, email });
    if (!parsed.success) {
      const bad = (['firstName', 'lastName', 'email'] as const).find((f) => parsed.error.issues.some((i) => i.path[0] === f)) ?? 'firstName';
      setFieldError({ field: bad, code: FIELD_CODES[bad] });
      return;
    }
    setFieldError(null);
    const plan = planState.build();
    if (typeof plan === 'string') return setError(plan);
    const badPlan = invitePlanError(plan, today);
    if (badPlan) return setError(codeForMessage(badPlan, 'invite_plan_invalid'));

    setSending(true);
    startTransition(async () => {
      try {
        const ticked = matches.filter((f) => !unticked.has(f.id));
        const outcome = await inviteClient({
          invite: parsed.data,
          plan,
          today,
          formIds: ticked.filter((f) => f.kind !== 'assessment').map((f) => f.id),
          assessmentIds: ticked.filter((f) => f.kind === 'assessment').map((f) => f.id),
        });
        if (!outcome.ok) return setError(outcome.code);
        const { result: r } = outcome;
        if (r.status === 'sent' || r.status === 'resent' || r.status === 'with_another_coach') {
          onSent({
            firstName: parsed.data.firstName,
            email: parsed.data.email,
            expiresAt: outcome.expiresAt,
            planStep: outcome.planError ? null : planStep(plan),
            planError: outcome.planError,
            formsError: outcome.formsError ?? null,
            assessmentsError: outcome.assessmentsError ?? null,
            note: r.status === 'with_another_coach' || r.message ? statusView(r.status, r.message) : null,
          });
          return;
        }
        setResult(statusView(r.status, r.message));
      } catch (e) {
        setError(failureCode(e, 'invite_send_offline'));
      } finally {
        setSending(false);
      }
    });
  }

  const invalid = (name: FieldError['field']) =>
    fieldError?.field === name ? { 'aria-invalid': true, 'aria-describedby': 'invite-field-error' } : {};
  // "What Ana gets:" once a first name is typed, "What they get:" before.
  const getsLead = firstName.trim() ? `What ${firstName.trim()} gets:` : 'What they get:';

  return (
    <form id={formId} onSubmit={onSubmit} className={styles.inviteForm} noValidate>
      <div className={styles.nameGrid}>
        {/* Someone else's details, not the coach's: no contact AutoFill, spell-check or autocorrect on names. Safari
            ignores autocomplete="off", so notAContact gives each field a name with "search" in it, which keeps the
            contact card away; the form reads React state, not form data. */}
        <TextField
          label="First name"
          {...notAContact('invite-first')}
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          {...invalid('firstName')}
        />
        <TextField
          label="Last name"
          {...notAContact('invite-last')}
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          {...invalid('lastName')}
        />
      </div>
      <TextField
        label="Email"
        {...notAContact('invite-email')}
        type="email"
        inputMode="email"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        hint="They'll sign in to the app with this email."
        {...invalid('email')}
      />
      {fieldError ? (
        <ErrorText id="invite-field-error" code={fieldError.code}>
          {FIELD_MESSAGES[fieldError.field]}
        </ErrorText>
      ) : null}

      {matches.length > 0 ? (
        <fieldset className={styles.savedForms}>
          <legend className={styles.savedFormsTitle}>
            {`${formatFullName({ firstName: firstName.trim(), lastName: lastName.trim() })} has ${savedItemsPhrase(
              matches.filter((f) => f.kind === 'assessment').length,
              matches.filter((f) => f.kind !== 'assessment').length,
            )}`}
          </legend>
          {matches.map((f) => (
            <label key={f.id} className={styles.savedForm}>
              <input
                type="checkbox"
                checked={!unticked.has(f.id)}
                onChange={(e) =>
                  setUnticked((old) => {
                    const next = new Set(old);
                    if (e.target.checked) next.delete(f.id);
                    else next.add(f.id);
                    return next;
                  })
                }
              />
              <span suppressHydrationWarning>
                {f.kind === 'assessment'
                  ? `Add the Initial assessment (${formatPlainDay(f.createdAt.slice(0, 10))}) to their profile`
                  : `Add “${f.name}” (${formatPlainDay(localDateOf(f.createdAt))}) to their profile`}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}

      <InvitePlanStep plan={planState} today={today} library={library} programs={programs} hints={hints} onChange={() => setError(null)} />

      <p className={styles.getsLine}>
        <b>{getsLead}</b> an email &ldquo;{coachName} invited you to Sovafit&rdquo; with a Join button. The link works for 14 days.
      </p>

      {error ? <ErrorText code={error} /> : null}
      {result ? <p role="status" className={styles.status}><StatusChip view={result} /></p> : null}
    </form>
  );
}

function SentView({ sent }: { sent: Sent }) {
  return (
    <div className={styles.sentView}>
      <span aria-hidden="true" className={styles.sentTick}>✓</span>
      <p className={styles.sentLine}>
        We emailed <b>{sent.email}</b>.
        {sent.expiresAt ? (
          <>
            {' '}The link works until <b>{expiryFormat.format(new Date(sent.expiresAt))}</b>.
          </>
        ) : null}
      </p>
      {sent.note ? <p className={styles.status}><StatusChip view={sent.note} /></p> : null}
      {sent.planError ? <ErrorText code={sent.planError} /> : null}
      {sent.formsError ? <ErrorText code={sent.formsError} /> : null}
      {sent.assessmentsError ? <ErrorText code={sent.assessmentsError} /> : null}
      <div className={styles.nextSteps}>
        <h3 className={styles.startHeading}>Next steps for {sent.firstName}</h3>
        <ol className={styles.stepList}>
          <li>Open the email on their phone and tap <b>Join</b></li>
          <li>Choose a password in the Sovafit app</li>
          {sent.planStep ? (
            <li>
              {sent.planStep.lead ? `${sent.planStep.lead} ` : null}
              <b>{sent.planStep.name}</b>
              {sent.planStep.rest}
            </li>
          ) : null}
        </ol>
      </div>
      <p className={styles.startNote}>
        {sent.firstName} shows on Clients as &ldquo;Invited&rdquo; until they join. You can resend from there.
      </p>
    </div>
  );
}
