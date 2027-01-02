import { selectionProps } from '../../theme/selection';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { DeleteConfirmDialog } from '@/components/settings/delete-confirm-dialog';
import { BackCircle } from '@/components/settings/settings-list';
import { Button, Divider, ErrorText, Screen, TextField } from '@/components/ui';
import { deleteButtonStyle, deleteCalloutStyle, deleteFieldStyle } from '@/components/ui/painter-account';
import { ladderText, painterCardStyle } from '@/components/ui/painter-style';
import { grantAccountDeletedPass } from '@/lib/account-deleted-pass';
import { DELETE_LIST, DELETE_WORD, canConfirmDelete, deleteMyAccount, deleteWithReauth, historyWarning, type DeleteResult } from '@/lib/delete-account';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { answerDeleteConfirm, type DeleteConfirmAnswer } from '@/lib/delete-confirm';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useLargeText } from '@/lib/use-large-text';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

/**
 * Settings -> Privacy -> Delete account (approved account-canvas Delete board). What is erased, the coach warning, type
 * DELETE (any letter case) to turn the button on. On success it goes to the "Your account has been deleted" screen, which signs out.
 * A coach signed in on the phone gets the server's "write to support" message and nothing is deleted.
 * P16: the button now opens "Are you sure?" (No closes it, the typed DELETE stays); only Yes runs confirm(), unchanged.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const { text, space, caret, scheme } = useTheme();
  const coach = useCoachProfile();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  // Set when the server asked for a fresh sign-in (reauth_required): its message, shown above a password field.
  const [reauth, setReauth] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [asking, setAsking] = useState(false);
  const [focused, setFocused] = useState(false);
  // Set while a Yes is running, so a double tap on Yes can never send two deletions.
  const running = useRef(false);
  // The password worked but the deletion gave no clear answer: the next Yes asks the server again before signing in.
  const signedIn = useRef(false);
  // When the question opened: from the tap, and again once it is on show (a slow phone draws it later). Not the wall clock,
  // which can be set back.
  const askedAt = useRef(0);
  const opened = () => {
    askedAt.current = performance.now();
  };
  const email = useSession().session?.user.email ?? null;
  const ready = canConfirmDelete(typed) && !busy && (reauth === null || password.length > 0);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/privacy'));

  async function confirm() {
    setBusy(true);
    setError(null);
    // After a reauth_required answer: sign in again with the password, then retry the deletion.
    const result: DeleteResult = reauth === null ? await deleteMyAccount(supabase) : await deleteWithReauth(supabase, email, password, signedIn.current);
    signedIn.current = result.status === 'retry' && result.signedIn === true;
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

  const answer = (a: DeleteConfirmAnswer) => answerDeleteConfirm(a, running, () => setAsking(false), confirm, performance.now() - askedAt.current);
  const large = useLargeText();
  const btn = deleteButtonStyle(ready || busy, scheme);
  const callout = deleteCalloutStyle(scheme);

  const footer = (
    <View style={[!large && styles.foot, { gap: space[2] }]}>
      {large ? null : <Divider edge="top" />}
      <Pressable
        testID="delete-account-confirm"
        onPress={() => {
          opened();
          setAsking(true);
        }}
        disabled={!ready}
        accessibilityRole="button"
        accessibilityLabel="Delete my account"
        accessibilityState={{ disabled: !ready, busy }}
        style={({ pressed }) => [btn.box, pressed && styles.pressed]}
      >
        {busy ? (
          <ActivityIndicator color={btn.spinner} accessibilityLabel="Deleting your account" />
        ) : (
          <Text style={btn.label}>Delete my account</Text>
        )}
      </Pressable>
      {error ? <ErrorText testID="delete-account-error" code={error.code}>{error.text}</ErrorText> : null}
      {/* Only while it's off: any letter case works, so "type DELETE" next to an on button read as wrong (b11 review). */}
      {ready || busy ? null : (
        <Text style={[ladderText('meta', scheme), styles.centre]}>
          {canConfirmDelete(typed) ? 'The button turns on once you enter your password.' : `The button turns on once you type ${DELETE_WORD}.`}
        </Text>
      )}
      {/* A real button, not a "Cancel" link: the way out is the ‹ at the top or this. */}
      <Button testID="delete-account-cancel" variant="secondary" title="Keep my account" onPress={back} />
      <DeleteConfirmDialog visible={asking} scheme={scheme} onShow={opened} onNo={() => answer('no')} onYes={() => answer('yes')} />
    </View>
  );

  return (
    // At large text the buttons and their line fill a small phone's screen, so they scroll with the page instead of
    // covering the "type DELETE" field. At normal sizes they stay pinned.
    <Screen footer={large ? undefined : footer}>
      <View style={{ gap: space[3.5] }}>
        <View style={styles.startSelf}>
          <BackCircle testID="delete-account-back" label="Back to Privacy" fallback="/privacy" />
        </View>
        <Text style={ladderText('pageTitle', scheme)} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          Delete your account?
        </Text>
        {/* The hero (audit G5 section 12B): what is erased, with the coach warning nested in it. */}
        <View style={painterCardStyle('hero', scheme)}>
          <Text style={[text('body'), styles.body, { color: palette.text }]}>This permanently erases everything in Sovafit that belongs to you:</Text>
          <View style={styles.list} testID="delete-account-list">
            {DELETE_LIST.map((item) => (
              <View key={item} style={[styles.bulletRow, { gap: space[2] }]}>
                <Text style={[text('body'), styles.bullet]}>•</Text>
                <Text style={[text('body'), styles.bullet, styles.flex]}>{item}</Text>
              </View>
            ))}
          </View>
          <View style={callout.box}>
            <Text style={callout.text} testID="delete-account-warning">
              {historyWarning(coach?.name)}
            </Text>
          </View>
        </View>
        <View style={[painterCardStyle('l1', scheme), styles.confirmCard]}>
        <Text style={ladderText('cardTitle', scheme)} nativeID="delete-confirm-label">
          Type {DELETE_WORD} to confirm
        </Text>
        <TextInput
          selectionColor={caret}
          {...selectionProps}
          testID="delete-account-input"
          value={typed}
          onChangeText={(v) => {
            setTyped(v);
            setError(null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!busy}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          returnKeyType="done"
          accessibilityLabel={`Type ${DELETE_WORD} to confirm`}
          accessibilityLabelledBy="delete-confirm-label"
          style={[text('sectionHeading'), deleteFieldStyle(focused, scheme), styles.input]}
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
        {large ? footer : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  startSelf: { alignSelf: 'flex-start' },
  body: { fontSize: 15, lineHeight: 21 },
  // The mockup's list: 14/20 600, 6 pt between items.
  list: { gap: 6 },
  bulletRow: { flexDirection: 'row', paddingLeft: 4 },
  bullet: { fontSize: 14, lineHeight: 20, color: palette.text },
  confirmCard: { padding: 14, gap: 8 },
  input: { fontSize: 20, letterSpacing: 1 },
  // The pinned footer sits under a divider hairline (frame c1).
  foot: { paddingTop: 12 },
  centre: { textAlign: 'center' },
  pressed: { opacity: pressedOpacity },
});
