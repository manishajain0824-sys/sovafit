import { FirstName, LastName, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, UNDER_18_MESSAGE, birthDateFromParts, localToday, passwordBytes, type BirthDateParts } from '@caltracker/shared';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { authLeadStrongStyle, authLeadStyle, authSpinnerColor } from '@/components/ui/painter-auth';
import { ADULT_MISSING, AgreementAsk, ConsentBanner, ConsentTick, QuietButton } from '@/components/consent/consent-parts';
import { BirthDateFields, TickBox } from '@/components/profile/birth-date-fields';
import { Button, ErrorText, TextButton, TextField, type TextFieldHandle } from '@/components/ui';
import { joinCode, joinInvite, joinMessage, loadInvite, type InviteDetails, type JoinFailure } from '@/lib/join-invite';
import { joinQuestion } from '@/lib/claim';
import { agreementShown, tickNow } from '@/lib/join-consent';
import { agreementQueue, askOnJoin, joinConsentOn } from '@/lib/join-consent-api';
import { useSession } from '@/lib/session';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';
import type { ErrorCode } from '@caltracker/shared';

// Opened by caltracker://invite/{token} (the "Open in CalTracker" button on the web invite page).
// The client sees the coach's details pre-filled and only chooses a password; there is no confirmation email.
// Design: docs/superpowers/specs/2026-11-05-invite-join-design.md

/** Reasons that mean "you have an account now, or already had one": offer Sign in with the email filled in. */
const SIGN_IN_REASONS: JoinFailure['reason'][] = ['account_exists', 'used', 'joined_sign_in_failed'];

export default function JoinInvite() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { session } = useSession();
  const { text, space, scheme } = useTheme();

  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  // Age gate (8 Dec 2026): date of birth required, and the "I'm 18 or older" box ticked.
  const [dob, setDob] = useState<BirthDateParts>({ day: '', month: '', year: '' });
  const [adult, setAdult] = useState(false);
  // Join consent (lib/join-consent.ts): read with the invite, so the box never appears under someone's finger. Off or
  // unreadable: today's screen. Once the box is on the screen it stays.
  const [consentOn, setConsentOn] = useState(false);
  const [health, setHealth] = useState(false);
  const [underAge, setUnderAge] = useState(false);
  // Errors checked on the phone, each shown under its field.
  const [fieldErrors, setFieldErrors] = useState<{ firstName?: ErrorCode; lastName?: ErrorCode; password?: ErrorCode; dob?: ErrorCode; adult?: ErrorCode; health?: ErrorCode }>({});
  const lastRef = useRef<TextFieldHandle>(null);
  const passwordRef = useRef<TextFieldHandle>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  /** Presses of Join, so the missing health tick is shown again on each one. */
  const [presses, setPresses] = useState(0);
  const [failure, setFailure] = useState<JoinFailure | null>(null);

  const load = useCallback(async () => {
    setInvite(null);
    const [details, on] = await Promise.all([loadInvite(supabase, token), joinConsentOn()]);
    setConsentOn(on);
    setInvite(details);
    if (details.status === 'valid') {
      setFirstName(details.firstName);
      setLastName(details.lastName);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const goSignIn = (email?: string) => router.replace({ pathname: '/sign-in', params: email ? { email } : {} });

  async function submit() {
    if (invite?.status !== 'valid' || busy) return;
    const first = FirstName.safeParse(firstName);
    const last = LastName.safeParse(lastName);
    const birth = birthDateFromParts(dob, localToday());
    // Under 18 is refused whatever the box says, with a calm screen of its own.
    if (!birth.ok && birth.reason === 'under_18') {
      setUnderAge(true);
      return;
    }
    const found = {
      firstName: first.success ? undefined : ('join_first_name_invalid' as const),
      lastName: last.success ? undefined : ('invite_last_name_invalid' as const),
      // The limit counts bytes: accented letters and emoji take more than one.
      password:
        password.length < PASSWORD_MIN_LENGTH ? ('password_too_short' as const) : passwordBytes(password) > PASSWORD_MAX_LENGTH ? ('password_too_long' as const) : undefined,
      dob: birth.ok ? undefined : birth.reason === 'missing' ? ('dob_missing' as const) : ('dob_invalid' as const),
      adult: adult ? undefined : ('adult_confirm_required' as const),
      health: !consentOn || health ? undefined : ('health_consent_required' as const),
    };
    setFieldErrors(found);
    setPresses((n) => n + 1);
    setError(null);
    if (!first.success || !last.success || found.password || !birth.ok || !adult || found.health) return;
    setBusy(true);
    setError(null);
    setFailure(null);
    const tick = consentOn ? tickNow('join') : null;
    const result = await joinInvite(supabase, {
      token: token ?? '',
      password,
      firstName: first.data,
      lastName: last.data,
      dateOfBirth: birth.date,
      adult: true,
      ...(tick ? { agreement: agreementShown() } : {}),
    });
    setBusy(false);
    if (!result.ok && result.reason === 'under_18') {
      setUnderAge(true);
      return;
    }
    if (result.ok) {
      // Signed in: accept-invite already linked the coach, and "/" routes to Today.
      // Their yes is kept here too and sent once more (safe twice): an older server, or one that couldn't save it, must
      // not make the app ask again. Counted before the app opens.
      if (tick) void agreementQueue.add(result.userId, tick);
      setJoined(true);
      router.replace('/');
      return;
    }
    setFailure(result);
    setError({ code: joinCode(result.reason), text: joinMessage(result.reason, invite.workspaceName) });
  }

  if (joined || invite === null) {
    return <LoadingInvite />;
  }

  if (invite.status === 'offline' || invite.status === 'server') {
    return (
      <AuthShell title="Your invite">
        <ErrorText code={joinCode(invite.status)}>{joinMessage(invite.status, '')}</ErrorText>
        <Button testID="retry" title="Try again" onPress={() => void load()} />
      </AuthShell>
    );
  }

  if (invite.status !== 'valid') {
    const title = invite.status === 'expired' ? 'Invite expired' : invite.status === 'used' ? 'Invite already used' : 'Invite not valid';
    return (
      <AuthShell title={title}>
        <Text style={authLeadStyle(scheme)} testID="invite-problem">
          {joinMessage(invite.status, '')}
        </Text>
        <Button testID="go-sign-in" title="Go to sign in" onPress={() => goSignIn()} />
      </AuthShell>
    );
  }

  // Someone else is signed in on this phone: joining would switch accounts, so ask first.
  if (session && session.user.email?.toLowerCase() !== invite.email.toLowerCase()) {
    return (
      <AuthShell title={`Join ${invite.workspaceName}`}>
        <Text style={authLeadStyle(scheme)}>
          {`You're signed in as ${session.user.email ?? 'another account'}. Sign out to join ${invite.workspaceName} as ${invite.email}?`}
        </Text>
        <Button testID="sign-out-to-join" title="Sign out" onPress={() => void askToSignOut()} />
        <TextButton testID="stay-signed-in" title="Stay signed in" onPress={() => router.replace('/')} />
      </AuthShell>
    );
  }
  // Already signed in with the invited email (e.g. a removed client tapping a new invite): ask "Join <business>?"
  // first; opening the app on its own never joins a coach.
  if (session && token) return <AcceptAndEnter token={token} workspaceName={invite.workspaceName} userId={session.user.id} consentOn={consentOn} />;

  if (underAge) {
    return (
      <AuthShell title="Sovafit is for adults">
        <Text style={authLeadStyle(scheme)} testID="under-18">
          {UNDER_18_MESSAGE}
        </Text>
        <TextButton testID="under-18-back" title="Change my date of birth" onPress={() => setUnderAge(false)} />
      </AuthShell>
    );
  }

  const toggleAdult = () => {
    setAdult((a) => !a);
    setFieldErrors((f) => ({ ...f, adult: undefined }));
  };
  const offerSignIn = failure !== null && SIGN_IN_REASONS.includes(failure.reason);
  return (
    <AuthShell title={`Join ${invite.workspaceName}`} note="Your coach is waiting!">
      <View style={{ gap: space[1] }}>
        <Text style={text('sectionHeading')}>Email</Text>
        <Text style={authLeadStrongStyle(scheme)} testID="invite-email">{`You'll sign in with ${invite.email}`}</Text>
      </View>
      <TextField
        testID="name-input"
        label="First name"
        textContentType="givenName"
        autoComplete="given-name"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => lastRef.current?.focus()}
        value={firstName}
        onChangeText={(v) => {
          setFirstName(v);
          setFieldErrors((f) => ({ ...f, firstName: undefined }));
        }}
        error={fieldErrors.firstName}
      />
      <TextField
        ref={lastRef}
        testID="last-name-input"
        label="Last name"
        hint="Optional if you use one name."
        textContentType="familyName"
        autoComplete="family-name"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        value={lastName}
        onChangeText={(v) => {
          setLastName(v);
          setFieldErrors((f) => ({ ...f, lastName: undefined }));
        }}
        error={fieldErrors.lastName}
      />
      <TextField
        ref={passwordRef}
        testID="password-input"
        label="Create a password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        password
        eyeTestID="toggle-password"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        autoComplete="new-password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setFieldErrors((f) => ({ ...f, password: undefined }));
        }}
        error={fieldErrors.password}
      />
      <BirthDateFields
        value={dob}
        onChange={(v) => {
          setDob(v);
          setFieldErrors((f) => ({ ...f, dob: undefined }));
        }}
        error={fieldErrors.dob}
        hint="Only you and your coach can see it."
        wrapWhenLarge={consentOn}
      />
      {consentOn ? (
        <ConsentTick
          testID="adult-tick"
          label="I’m 18 or older"
          on={adult}
          onToggle={toggleAdult}
          {...(fieldErrors.adult ? { error: { code: fieldErrors.adult, text: ADULT_MISSING } } : {})}
        />
      ) : (
        <View style={{ gap: space[1] }}>
          <TickBox testID="adult-tick" label="I'm 18 or older" on={adult} onToggle={toggleAdult} />
          {fieldErrors.adult ? <ErrorText testID="adult-tick-error" code={fieldErrors.adult} /> : null}
        </View>
      )}
      {/* Not under "Go to sign in": nothing is agreed there. */}
      {consentOn && !offerSignIn ? (
        <AgreementAsk
          when="join"
          on={health}
          onToggle={() => {
            setHealth((h) => !h);
            setFieldErrors((f) => ({ ...f, health: undefined }));
          }}
          missing={fieldErrors.health ? presses : 0}
        />
      ) : null}
      {!error ? null : consentOn && (failure?.reason === 'offline' || failure?.reason === 'account_exists') ? (
        <ConsentBanner testID="join-error" tone={failure.reason === 'offline' ? 'error' : 'plain'} code={error.code}>
          {joinMessage(failure.reason, invite.workspaceName)}
        </ConsentBanner>
      ) : (
        <ErrorText testID="join-error" code={error.code}>{error.text}</ErrorText>
      )}
      {offerSignIn ? (
        <Button
          testID="go-sign-in"
          title="Go to sign in"
          onPress={() => goSignIn(failure.reason === 'joined_sign_in_failed' ? failure.email : invite.email)}
        />
      ) : (
        <Button testID="join-button" title={busy ? 'Joining...' : 'Join'} onPress={() => void submit()} busy={busy} />
      )}
    </AuthShell>
  );
}

/** Accepts this link's invite for the signed-in email, then enters the app. */
function AcceptAndEnter({ token, workspaceName, userId, consentOn }: { token: string; workspaceName: string; userId: string; consentOn: boolean }) {
  // Opening the invite link is the client's choice, but joining still waits for a tap on "Join <business>", with what
  // the coach will see spelled out (same question as Home).
  const { join } = useSession();
  const router = useRouter();
  const { scheme } = useTheme();
  const [joining, setJoining] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState<JoinFailure['reason'] | null>(null);
  // Join consent: null while we look whether this person agreed before (only with the switch on).
  const [ask, setAsk] = useState<boolean | null>(consentOn ? null : false);
  const [health, setHealth] = useState(false);
  const [missing, setMissing] = useState(0);
  const question = joinQuestion(workspaceName);

  useEffect(() => {
    if (!consentOn) return;
    let alive = true;
    void askOnJoin(userId).then((v) => {
      if (alive) setAsk(v);
    });
    return () => {
      alive = false;
    };
  }, [consentOn, userId]);

  async function accept() {
    if (ask && !health) {
      setMissing((n) => n + 1);
      return;
    }
    setJoining(true);
    setRefused(null);
    const tick = ask ? tickNow('join') : null;
    // Agreed "by joining": only when a coach really was linked.
    const answer = await join({ token });
    if (answer.ok) {
      if (tick) void agreementQueue.add(userId, tick);
      setDone(true);
      return;
    }
    setRefused(answer.reason);
    setJoining(false);
  }

  if (done) return <Redirect href="/" />;
  if (ask === null) return <LoadingInvite />;
  return (
    <AuthShell title={question.title}>
      <Text style={authLeadStyle(scheme)} testID="join-invite-question">
        {question.body}
      </Text>
      {ask ? (
        <AgreementAsk
          when="join"
          on={health}
          onToggle={() => {
            setHealth((h) => !h);
            setMissing(0);
          }}
          missing={missing}
        />
      ) : null}
      {refused ? (
        <ErrorText testID="join-refused" code={joinCode(refused)}>{joinMessage(refused, workspaceName)}</ErrorText>
      ) : null}
      <Button testID="join-invite" title={question.button} onPress={() => void accept()} busy={joining} />
      {ask ? (
        <QuietButton testID="join-invite-not-now" title="Not now" onPress={() => router.replace('/')} />
      ) : (
        <TextButton testID="join-invite-not-now" title="Not now" onPress={() => router.replace('/')} />
      )}
    </AuthShell>
  );
}

function LoadingInvite() {
  const { scheme } = useTheme();
  return (
    <AuthShell title="Your invite">
      <ActivityIndicator size="large" color={authSpinnerColor(scheme)} accessibilityLabel="Loading your invite" />
    </AuthShell>
  );
}
