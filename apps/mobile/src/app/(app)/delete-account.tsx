import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { BackCircle } from '@/components/settings/settings-list';
import { Button, ErrorText, Screen, TextField } from '@/components/ui';
import { grantAccountDeletedPass } from '@/lib/account-deleted-pass';
import { DELETE_LIST, DELETE_WORD, canConfirmDelete, deleteMyAccount, deleteWithReauth, historyWarning, type DeleteResult } from '@/lib/delete-account';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { palette, pressedOpacity, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

/**
 * Settings -> Privacy -> Delete account (approved account-canvas Delete board). What is erased, the coach warning, type
 * DELETE (any letter case) to turn the button on. On success it goes to the "Your account has been deleted" screen, which signs out.
 * A coach signed in on the phone gets the server's "write to support" message and nothing is deleted.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const { text, space, caret } = useTheme();
  const coach = useCoachProfile();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  // Set when the server asked for a fresh sign-in (reauth_required): its message, shown above a password field.
  const [reauth, setReauth] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const email = useSession().session?.user.email ?? null;
  const ready = canConfirmDelete(typed) && !busy && (reauth === null || password.length > 0);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/privacy'));

  async function confirm() {
    setBusy(true);
    setError(null);
    // After a reauth_required answer: sign in again with the password, then retry the deletion.
    const result: DeleteResult = reauth === null ? await deleteMyAccount(supabase) : await deleteWithReauth(supabase, email, password);
    if (result.status === 'deleted') {
      grantAccountDeletedPass();
      router.replace('/account-deleted');
      return;
    }
    setBusy(false);
    if (result.status === 'reauth_required') {
      // First time: ask for the password (the message says why). Again after signing in: say so under the button.
      if (reauth !== null) setError({ code: 'delete_reauth_required', text: result.message });
      setReauth(result.message);
      return;
    }
    if (result.status === 'reauth_failed') {
      setError({ code: 'delete_reauth_failed', text: result.message });
      return;
    }
    setError({ code: result.status === 'coach_account' ? 'delete_coach_account' : 'delete_account_failed', text: result.message });
  }

  const footer = (
    <View style={{ gap: space[2] }}>
      <Pressable
        testID="delete-account-confirm"
        onPress={() => void confirm()}
        disabled={!ready}
        accessibilityRole="button"
        accessibilityLabel="Delete my account"
        accessibilityState={{ disabled: !ready, busy }}
        style={({ pressed }) => [styles.button, ready && styles.buttonOn, pressed && styles.pressed]}
      >
        {busy ? (
          <ActivityIndicator color={palette.dangerDeep} accessibilityLabel="Deleting your account" />
        ) : (
          <Text style={[text('screenTitle'), styles.buttonLabel, ready && styles.buttonLabelOn]}>Delete my account</Text>
        )}
      </Pressable>
      {error ? <ErrorText testID="delete-account-error" code={error.code}>{error.text}</ErrorText> : null}
      {/* Only while it's off: any letter case works, so "type DELETE" next to an on button read as wrong (b11 review). */}
      {ready || busy ? null : (
        <Text style={[text('caption'), styles.centre, styles.hint]}>
          {canConfirmDelete(typed) ? 'The button turns on once you enter your password.' : `The button turns on once you type ${DELETE_WORD}.`}
        </Text>
      )}
      {/* A real button, not a "Cancel" link: the way out is the ‹ at the top or this. */}
      <Button testID="delete-account-cancel" variant="secondary" title="Keep my account" onPress={back} />
    </View>
  );

  return (
    <Screen footer={footer}>
      <View style={{ gap: space[4.5] }}>
        <View style={styles.startSelf}>
          <BackCircle testID="delete-account-back" label="Back to Privacy" fallback="/privacy" />
        </View>
        <Text style={[text('screenTitle'), styles.title]} accessibilityRole="header">
          Delete your account?
        </Text>
        <Text style={[text('body'), styles.body]}>This permanently erases everything in Sovafit that belongs to you:</Text>
        <View style={styles.list} testID="delete-account-list">
          {DELETE_LIST.map((item) => (
            <View key={item} style={[styles.bulletRow, { gap: space[2] }]}>
              <Text style={[text('body'), styles.body]}>•</Text>
              <Text style={[text('body'), styles.body, styles.flex]}>{item}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.callout, { paddingHorizontal: space[4], paddingVertical: space[3.5] }]}>
          <Text style={[text('sectionHeading'), styles.calloutText]} testID="delete-account-warning">
            {historyWarning(coach?.name)}
          </Text>
        </View>
        <Text style={[text('sectionHeading'), styles.label]} nativeID="delete-confirm-label">
          Type {DELETE_WORD} to confirm
        </Text>
        <TextInput
          selectionColor={caret}
          testID="delete-account-input"
          value={typed}
          onChangeText={(v) => {
            setTyped(v);
            setError(null);
          }}
          editable={!busy}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          returnKeyType="done"
          accessibilityLabel={`Type ${DELETE_WORD} to confirm`}
          accessibilityLabelledBy="delete-confirm-label"
          style={[text('sectionHeading'), styles.input, { paddingHorizontal: space[3.5] }]}
        />
        {reauth !== null ? (
          <View style={{ gap: space[2] }} testID="delete-account-reauth">
            <Text style={[text('body'), styles.body]}>{reauth}</Text>
            <TextField
              testID="delete-account-password"
              label={email ? `Password for ${email}` : 'Password'}
              password
              eyeTestID="delete-account-toggle-password"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              editable={!busy}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError(null);
              }}
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  link: { minHeight: tapTarget.min, justifyContent: 'center' },
  centreSelf: { alignSelf: 'center' },
  startSelf: { alignSelf: 'flex-start' },
  linkLabel: { fontSize: 16 },
  title: { fontSize: 30 },
  body: { fontSize: 16, lineHeight: 23 },
  // The board's list: 6 pt between items.
  list: { gap: 6 },
  bulletRow: { flexDirection: 'row', paddingLeft: 6 },
  callout: {
    borderWidth: borderWidth.card,
    borderColor: palette.line,
    borderRadius: 18,
    backgroundColor: palette.celebrateBg,
  },
  calloutText: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 15 },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: borderWidth.card,
    borderColor: palette.line,
    fontSize: 18,
    letterSpacing: 1,
    color: palette.ink,
  },
  // Off: the board's pale red. On: filled red, so it's clear the button now works.
  button: {
    minHeight: 52,
    borderRadius: 16,
    borderWidth: borderWidth.card,
    borderColor: palette.danger,
    backgroundColor: palette.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonOn: { backgroundColor: palette.danger },
  buttonLabel: { fontSize: 17, color: palette.dangerDeep },
  buttonLabelOn: { color: white },
  hint: { fontSize: 13 },
  centre: { textAlign: 'center' },
  pressed: { opacity: pressedOpacity },
});
