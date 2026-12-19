import { PASSWORD_MIN_LENGTH } from '@caltracker/shared';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { authLeadStyle } from '@/components/ui/painter-auth';
import { Button, ErrorText, TextButton, TextField, type TextFieldHandle } from '@/components/ui';
import { isCoachUser } from '@/lib/coach-account';
import { completeClientReset, resetTokenFromLink } from '@/lib/reset-link';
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

  const goSignIn = () => router.replace('/sign-in');

  async function submit() {
    if (busy || !tokenHash) return;
    if (password !== confirm) {
      setError({ code: 'password_mismatch' });
      return;
    }
    setBusy(true);
    setError(null);
    const result = await completeClientReset(supabase, { tokenHash, password }, isCoachUser);
    setBusy(false);
    // Signed in by the link and password set: on to the app (the session listener has claimed the workspace).
    if (result.ok) router.replace('/');
    else setError({ code: result.code });
  }

  if (!tokenHash) {
    return (
      <AuthShell title="This link didn't work">
        <Text style={authLeadStyle(scheme)}>Ask for a new one with “Forgot password?” on the sign-in screen.</Text>
        <Button testID="go-sign-in" title="Back to sign in" onPress={goSignIn} />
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
