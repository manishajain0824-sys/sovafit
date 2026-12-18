import { FirstName, LastName, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, UNDER_18_MESSAGE, birthDateFromParts, localToday, passwordBytes, type BirthDateParts } from '@caltracker/shared';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { authLeadStrongStyle, authLeadStyle, authSpinnerColor } from '@/components/ui/painter-auth';
import { BirthDateFields, TickBox } from '@/components/profile/birth-date-fields';
import { Button, ErrorText, TextButton, TextField, type TextFieldHandle } from '@/components/ui';
import { joinCode, joinInvite, joinMessage, loadInvite, type InviteDetails, type JoinFailure } from '@/lib/join-invite';
import { joinQuestion } from '@/lib/claim';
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
  const [underAge, setUnderAge] = useState(false);
  // Errors checked on the phone, each shown under its field.
  const [fieldErrors, setFieldErrors] = useState<{ firstName?: ErrorCode; lastName?: ErrorCode; password?: ErrorCode; dob?: ErrorCode; adult?: ErrorCode }>({});
  const lastRef = useRef<TextFieldHandle>(null);
  const passwordRef = useRef<TextFieldHandle>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  const [failure, setFailure] = useState<JoinFailure | null>(null);

  const load = useCallback(async () => {
    setInvite(null);
    const details = await loadInvite(supabase, token);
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
    };
    setFieldErrors(found);
    setError(null);
    if (!first.success || !last.success || found.password || !birth.ok || !adult) return;
    setBusy(true);
    setError(null);
    setFailure(null);
    const result = await joinInvite(supabase, {
      token: token ?? '',
      password,
      firstName: first.data,
      lastName: last.data,
      dateOfBirth: birth.date,
      adult: true,
    });
    setBusy(false);
    if (!result.ok && result.reason === 'under_18') {
      setUnderAge(true);
      return;
    }
    if (result.ok) {
      // Signed in: accept-invite already linked the coach, and "/" routes to Today.
      setJoined(true);
      router.replace('/');
      return;
    }
    setFailure(result);
    setError({ code: joinCode(result.reason), text: joinMessage(result.reason, invite.workspaceName) });
  }

  if (joined || invite === null) {
    return (
      <AuthShell title="Your invite">
        <ActivityIndicator size="large" color={authSpinnerColor(scheme)} accessibilityLabel="Loading your invite" />
      </AuthShell>
    );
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
  if (session) return <AcceptAndEnter workspaceName={invite.workspaceName} />;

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
      />
      <View style={{ gap: space[1] }}>
        <TickBox
          testID="adult-tick"
          label="I'm 18 or older"
          on={adult}
          onToggle={() => {
            setAdult((a) => !a);
            setFieldErrors((f) => ({ ...f, adult: undefined }));
          }}
        />
        {fieldErrors.adult ? <ErrorText testID="adult-tick-error" code={fieldErrors.adult} /> : null}
      </View>
      {error ? <ErrorText testID="join-error" code={error.code}>{error.text}</ErrorText> : null}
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

/** Accepts the pending invite for the signed-in email once, then enters the app. */
function AcceptAndEnter({ workspaceName }: { workspaceName: string }) {
  // Opening the invite link is the client's choice, but joining still waits for a tap on "Join <business>", with what
  // the coach will see spelled out (same question as Home).
  const { join } = useSession();
  const router = useRouter();
  const { scheme } = useTheme();
  const [joining, setJoining] = useState(false);
  const [done, setDone] = useState(false);
  const question = joinQuestion(workspaceName);

  async function accept() {
    setJoining(true);
    await join();
    setDone(true);
  }

  if (done) return <Redirect href="/" />;
  return (
    <AuthShell title={question.title}>
      <Text style={authLeadStyle(scheme)} testID="join-invite-question">
        {question.body}
      </Text>
      <Button testID="join-invite" title={question.button} onPress={() => void accept()} busy={joining} />
      <TextButton testID="join-invite-not-now" title="Not now" onPress={() => router.replace('/')} />
    </AuthShell>
  );
}
