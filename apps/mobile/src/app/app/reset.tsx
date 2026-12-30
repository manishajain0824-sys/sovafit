import { PASSWORD_MIN_LENGTH } from '@caltracker/shared';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { authLeadStyle } from '@/components/ui/painter-auth';
import { Button, ErrorText, TextButton, TextField, type TextFieldHandle } from '@/components/ui';
import { isCoachUser } from '@/lib/coach-account';
import { completeClientReset, resetTokenFromLink } from '@/lib/reset-link';
import { holdSessionForReset, type Hold } from '@/lib/reset-hold';
import { SIGN_OUT_FAILED, signOutAndForget } from '@/lib/sign-out';
import { okToLoseUnsent } from '@/lib/sign-out-prompt';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

// Opened by https://sovafit.app/app/reset?token_hash=... (the "Reset password" email a client asked for in the app).
// Nothing is spent on opening it: the token is verified when the client presses Save (lib/reset-link.ts).
export default function ResetPassword() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token_hash?: string }>();
  const url = Linking.useLinkingURL();
  const tokenHash = resetTokenFromLink(params.token_hash, url);
  const { scheme } = useTheme();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  const confirmRef = useRef<TextFieldHandle>(null);

  // A reset link must never quietly switch accounts: if this phone is signed in (someone else's link, or a forgotten
  // password on a phone that is still signed in), the person signs out first, with the normal wiping sign-out.
  const [signedInEmail, setSignedInEmail] = useState<string | null | undefined>(undefined); // undefined = checking
  const [signingOut, setSigningOut] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null | undefined>(undefined); // set once saved
  const [signOutError, setSignOutError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    supabase.auth
      .getSession()
      .then(({ data }) => live && setSignedInEmail(data.session ? (data.session.user.email ?? 'this account') : null))
      .catch(() => live && setSignedInEmail(null));
    return () => {
      live = false;
    };
  }, []);

  // The link signs the phone in before the password is saved: the app's session listener waits (reset-hold.ts) so this
  // screen stays up to show the result. The hold is let go when the screen is left (blur, unmount, Back, Continue),
  // but never while the save is in flight: the save's own end lets go if the person has already left.
  const release = useRef<Hold | null>(null);
  const saving = useRef(false);
  const left = useRef(false);
  const letGo = (): Promise<void> => {
    const end = release.current;
    release.current = null;
    return end ? end.end() : Promise.resolve();
  };
  useFocusEffect(
    useCallback(() => {
      left.current = false;
      return () => {
        left.current = true;
        if (!saving.current) void letGo();
      };
    }, []),
  );
  useEffect(
    () => () => {
      left.current = true;
      if (!saving.current) void letGo();
    },
    [],
  );

  const goSignIn = () => {
    if (saving.current) return;
    void letGo().then(() => router.replace('/sign-in'));
  };

  async function signOutFirst() {
    // Signing out wipes what this phone saved for the account that is signed in: same warning as Sign out.
    if (!(await okToLoseUnsent())) return;
    setSigningOut(true);
    setSignOutError(null);
    const done = await signOutAndForget();
    setSigningOut(false);
    if (done) setSignedInEmail(null);
    else setSignOutError(SIGN_OUT_FAILED);
  }

  async function submit() {
    if (saving.current || !tokenHash) return;
    if (password !== confirm) {
      setError({ code: 'password_mismatch' });
      return;
    }
    saving.current = true;
    setBusy(true);
    setError(null);
    release.current ??= holdSessionForReset();
    release.current.busy(true);
    try {
      const result = await completeClientReset(supabase, { tokenHash, password }, isCoachUser);
      // Every failure has already signed the phone out again (reset-link.ts): let go and stay here with the message.
      // Success keeps holding until Continue, so "Password set" shows. If the person left meanwhile, let go either way.
      if (!result.ok || left.current) await letGo();
      if (left.current) return;
      if (result.ok) {
        release.current?.busy(false);
        setDoneEmail(result.email);
      } else setError({ code: result.code });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (!tokenHash) {
    return (
      <AuthShell title="This link didn't work">
        <Text style={authLeadStyle(scheme)}>Ask for a new one with “Forgot password?” on the sign-in screen.</Text>
        <Button testID="go-sign-in" title="Back to sign in" onPress={goSignIn} />
      </AuthShell>
    );
  }
  if (doneEmail !== undefined) {
    return (
      <AuthShell title="Password set">
        <Text style={authLeadStyle(scheme)}>{doneEmail ? `Password set for ${doneEmail}.` : 'Your password is set.'}</Text>
        <Button testID="continue-after-reset" title="Continue" onPress={() => void letGo().then(() => router.replace('/'))} />
      </AuthShell>
    );
  }
  if (signedInEmail === undefined) return <AuthShell title="Set a new password">{null}</AuthShell>;
  if (signedInEmail !== null) {
    return (
      <AuthShell title="You're signed in">
        <Text style={authLeadStyle(scheme)}>This phone is signed in as {signedInEmail}. Sign out to reset a password for a different account.</Text>
        {signOutError ? <Text style={authLeadStyle(scheme)}>{signOutError}</Text> : null}
        <Button testID="sign-out-first" title={signingOut ? 'Signing out...' : 'Sign out and continue'} onPress={() => void signOutFirst()} busy={signingOut} />
        <TextButton testID="go-home" title="Cancel" onPress={() => router.replace('/')} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Set a new password" note={`At least ${PASSWORD_MIN_LENGTH} characters.`}>
      <TextField
        testID="new-password-input"
        label="New password"
        password
        eyeTestID="toggle-password"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        autoComplete="new-password"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => confirmRef.current?.focus()}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
      />
      <TextField
        ref={confirmRef}
        testID="confirm-password-input"
        label="Type it again"
        password
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        autoComplete="new-password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        value={confirm}
        onChangeText={(v) => {
          setConfirm(v);
          setError(null);
        }}
      />
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
      <Button testID="save-password" title={busy ? 'Saving...' : 'Save password'} onPress={() => void submit()} busy={busy} />
      <TextButton testID="go-sign-in" title="Back to sign in" onPress={goSignIn} />
    </AuthShell>
  );
}
