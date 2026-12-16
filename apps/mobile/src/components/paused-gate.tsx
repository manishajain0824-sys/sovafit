import { usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { PAUSED_COPY } from '@/lib/access';
import { PROGRESS_PHOTOS_ENABLED } from '@/lib/progress-photos-flag';
import { hasProgressPhotos, turnOffProgressPhotos } from '@/lib/progress-photos-api';
import { toPhotoError } from '@/lib/progress-photos-logic';
import { useSession } from '@/lib/session';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { useAccess } from '@/lib/use-access';
import { welcomeGate } from '@/lib/welcome-gate';
import { contentMaxWidth, palette, pressedOpacity, radius, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
// The app icon, as on the update screen.
import mark from '../../assets/images/update-mark.png';

// Coach billing step 4: a paused client is locked out (spec §5). After sign-in they see only this calm screen: the owl,
// one sentence, "Check again" and "Sign out". No prices, plans or upgrade wording (Apple). Nothing on the phone is
// deleted, and a workout logged offline keeps waiting to upload (the server refuses it as "not yet", never final).

const MAX_SCALE = 1.6;
const MARK = 96;

/** Renders the app, or the paused screen when the signed-in client's coach has paused them. */
/** Screens a paused client can still open: deleting their account (Apple 5.1.1(v)) and the screen after it. */
const OPEN_WHILE_PAUSED = new Set(['/delete-account', '/account-deleted']);

export function PausedGate({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const pathname = usePathname();
  const { status, recheck, checking } = useAccess(session?.user.id ?? null);
  if (session && status === 'paused' && !OPEN_WHILE_PAUSED.has(pathname)) return <PausedScreen onCheck={recheck} checking={checking} />;
  // Signed in, this phone's last answer not read yet (a moment, local only): cover the app instead of showing it, so a
  // paused client never glimpses it on a cold start. The app stays mounted underneath, in the same tree either way, so
  // nothing remounts and no navigation is lost when the cover goes.
  return (
    <View style={styles.fill}>
      {children}
      {session && status === 'checking' ? <View style={[StyleSheet.absoluteFill, styles.screen]} testID="paused-gate-checking" /> : null}
    </View>
  );
}

export function PausedScreen({ onCheck, checking }: { onCheck: () => void; checking: boolean }) {
  const router = useRouter();
  const { text, bigLabel } = useTheme();
  const insets = useSafeAreaInsets();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  // "Your progress photos": a paused client can still opt out and delete (the database only refuses upload/add/opt-in).
  const [photosRow, setPhotosRow] = useState(false);
  const [photosBusy, setPhotosBusy] = useState(false);
  const [photosMessage, setPhotosMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!PROGRESS_PHOTOS_ENABLED || !workspaceId || !userId) return; // flag off: no photos RPC, no row
    let live = true;
    // Through a definer function: a paused client reads no rows directly.
    hasProgressPhotos(workspaceId)
      .then((has) => live && setPhotosRow(has))
      .catch(() => undefined); // no signal or refused: no row, nothing else changes
    return () => {
      live = false;
    };
  }, [workspaceId, userId]);
  const turnOffPhotos = useCallback(() => {
    if (!workspaceId) return;
    Alert.alert(PAUSED_COPY.photosConfirmTitle, PAUSED_COPY.photosConfirmBody, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: PAUSED_COPY.photosConfirmGo,
        style: 'destructive',
        onPress: () => {
          setPhotosBusy(true);
          setPhotosMessage(null);
          turnOffProgressPhotos(workspaceId)
            .then((r) => {
              setPhotosRow(false);
              setPhotosMessage(r.filesRemoved ? PAUSED_COPY.photosDone : PAUSED_COPY.photosLeftover);
            })
            .catch((e: unknown) => setPhotosMessage(toPhotoError(e).message))
            .finally(() => setPhotosBusy(false));
        },
      },
    ]);
  }, [workspaceId]);
  // Today never loads behind this screen: let the welcome step aside now.
  useEffect(() => {
    welcomeGate.noToday();
  }, []);
  return (
    <View style={styles.screen} testID="paused-gate">
      <ScrollView bounces={false} contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space[6], paddingBottom: insets.bottom + space[6] }]}>
        <View style={styles.column}>
          <View style={styles.mark} accessible accessibilityRole="image" accessibilityLabel="Sovafit">
            <Image source={mark} style={styles.markImage} />
          </View>
          <Text style={[text('screenTitle'), styles.headline]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {PAUSED_COPY.headline}
          </Text>
          <Text style={[text('body'), styles.body]} maxFontSizeMultiplier={MAX_SCALE}>
            {PAUSED_COPY.body}
          </Text>
          <Text style={[text('caption'), styles.note]} maxFontSizeMultiplier={MAX_SCALE}>
            {PAUSED_COPY.note}
          </Text>
          {photosRow || photosMessage ? (
            <View style={styles.card} testID="paused-gate-photos">
              {photosRow ? (
                <>
                  <Text style={[text('sectionHeading'), styles.cardTitle]} accessibilityRole="header" maxFontSizeMultiplier={MAX_SCALE}>
                    {PAUSED_COPY.photosTitle}
                  </Text>
                  <Text style={[text('caption'), styles.note]} maxFontSizeMultiplier={MAX_SCALE}>
                    {PAUSED_COPY.photosBody}
                  </Text>
                  <Pressable
                    testID="paused-gate-photos-off"
                    onPress={turnOffPhotos}
                    disabled={photosBusy}
                    accessibilityRole="button"
                    accessibilityState={{ busy: photosBusy }}
                    accessibilityLabel={PAUSED_COPY.photosTurnOff}
                    style={({ pressed }) => [styles.link, (pressed || photosBusy) && { opacity: pressedOpacity }]}
                  >
                    <Text style={[text('body'), styles.linkText]} maxFontSizeMultiplier={MAX_SCALE}>
                      {PAUSED_COPY.photosTurnOff}
                    </Text>
                  </Pressable>
                </>
              ) : null}
              {photosMessage ? (
                <Text style={[text('caption'), styles.note]} accessibilityLiveRegion="polite" testID="paused-gate-photos-message" maxFontSizeMultiplier={MAX_SCALE}>
                  {photosMessage}
                </Text>
              ) : null}
            </View>
          ) : null}
          <Pressable
            testID="paused-gate-check"
            onPress={onCheck}
            disabled={checking}
            accessibilityRole="button"
            accessibilityState={{ busy: checking }}
            accessibilityLabel={PAUSED_COPY.check}
            style={({ pressed }) => [styles.button, styles.primary, (pressed || checking) && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.primaryText, bigLabel()]} maxFontSizeMultiplier={MAX_SCALE}>
              {PAUSED_COPY.check}
            </Text>
          </Pressable>
          <Pressable
            testID="paused-gate-sign-out"
            // Asks first and warns about anything not sent yet (askToSignOut), like every Sign out.
            onPress={() => void askToSignOut()}
            accessibilityRole="button"
            accessibilityLabel={PAUSED_COPY.signOut}
            style={({ pressed }) => [styles.button, styles.secondary, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.secondaryText]} maxFontSizeMultiplier={MAX_SCALE}>
              {PAUSED_COPY.signOut}
            </Text>
          </Pressable>
          {/* Apple 5.1.1(v): deleting the account is always possible. delete-account works while paused (service role). */}
          <Pressable
            testID="paused-gate-delete-account"
            onPress={() => router.push('/delete-account')}
            accessibilityRole="button"
            accessibilityLabel={PAUSED_COPY.deleteAccount}
            style={({ pressed }) => [styles.link, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('body'), styles.linkText]} maxFontSizeMultiplier={MAX_SCALE}>
              {PAUSED_COPY.deleteAccount}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { flex: 1, backgroundColor: palette.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space[6] },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', alignItems: 'center', gap: space[4] },
  mark: { width: MARK, height: MARK, borderRadius: 24, backgroundColor: palette.onBrand, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginBottom: space[2] },
  markImage: { width: MARK, height: MARK },
  headline: { fontSize: 30, color: palette.text, textAlign: 'center' },
  body: { color: palette.text, textAlign: 'center' },
  note: { color: palette.text2, textAlign: 'center' },
  button: {
    alignSelf: 'stretch',
    minHeight: Math.max(buttonMinHeight.phone, tapTarget.min),
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[6],
  },
  primary: { marginTop: space[4], backgroundColor: palette.primary },
  primaryText: { color: palette.onPrimary },
  secondary: { borderWidth: 1.5, borderColor: palette.line },
  secondaryText: { color: palette.text },
  card: { alignSelf: 'stretch', backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, borderRadius: radius.card, padding: space[4], gap: space[2], alignItems: 'center' },
  cardTitle: { color: palette.text, textAlign: 'center' },
  link: { minHeight: tapTarget.min, justifyContent: 'center', paddingHorizontal: space[4] },
  linkText: { color: palette.error, textDecorationLine: 'underline' },
});
