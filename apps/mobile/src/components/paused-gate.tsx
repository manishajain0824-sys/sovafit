import { useEffect, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { PAUSED_COPY } from '@/lib/access';
import { useSession } from '@/lib/session';
import { signOutNow } from '@/lib/sign-out-prompt';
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
export function PausedGate({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const { status, recheck, checking } = useAccess(session?.user.id ?? null);
  if (session && status === 'paused') return <PausedScreen onCheck={recheck} checking={checking} />;
  return <>{children}</>;
}

export function PausedScreen({ onCheck, checking }: { onCheck: () => void; checking: boolean }) {
  const { text } = useTheme();
  const insets = useSafeAreaInsets();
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
          <Pressable
            testID="paused-gate-check"
            onPress={onCheck}
            disabled={checking}
            accessibilityRole="button"
            accessibilityState={{ busy: checking }}
            accessibilityLabel={PAUSED_COPY.check}
            style={({ pressed }) => [styles.button, styles.primary, (pressed || checking) && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.primaryText]} maxFontSizeMultiplier={MAX_SCALE}>
              {PAUSED_COPY.check}
            </Text>
          </Pressable>
          <Pressable
            testID="paused-gate-sign-out"
            onPress={() => void signOutNow()}
            accessibilityRole="button"
            accessibilityLabel={PAUSED_COPY.signOut}
            style={({ pressed }) => [styles.button, styles.secondary, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.secondaryText]} maxFontSizeMultiplier={MAX_SCALE}>
              {PAUSED_COPY.signOut}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
