import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { deletedTickStyle } from '@/components/ui/painter-account';
import { ladderText } from '@/components/ui/painter-style';
import { accountDeletedPassed, clearAccountDeletedPass } from '@/lib/account-deleted-pass';
import { signOutAndForget } from '@/lib/sign-out';
import { useLargeText } from '@/lib/use-large-text';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "Your account has been deleted" (approved account-canvas Deleted board). Outside the signed-in area, so it stays on
 * screen while it signs out and forgets what this phone kept for the account; "Back to sign in" then opens sign-in.
 * Only after this app run's Delete account succeeded (account-deleted-pass.ts): a link alone goes to "/" and signs no one out.
 */
export default function AccountDeletedScreen() {
  const router = useRouter();
  const { text, space, bigLabel, scheme } = useTheme();
  const large = useLargeText();
  const signedOut = useRef<Promise<unknown> | null>(null);
  const [allowed] = useState(accountDeletedPassed);

  useEffect(() => {
    if (!allowed) return;
    // The account no longer exists, so signing out can fail on the server: the local session goes either way.
    signedOut.current ??= signOutAndForget()
      .catch(() => {})
      .finally(clearAccountDeletedPass);
  }, [allowed]);

  async function backToSignIn() {
    await signedOut.current;
    router.replace('/sign-in');
  }

  if (!allowed) return <Redirect href="/" />;

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      {/* Centred while it fits; at large text the page scrolls, so "Back to sign in" can always be reached. */}
      <ScrollView
        alwaysBounceVertical={false}
        contentContainerStyle={[styles.column, { gap: space[4.5], paddingHorizontal: space[6] }, large && { paddingVertical: space[6] }]}
      >
        {/* Painter frame e1: the tick in a primary circle with the onPrimary mark (decorative). */}
        <View style={deletedTickStyle(scheme).circle} accessible={false}>
          <Svg width={40} height={40} viewBox="0 0 24 24" fill="none" stroke={deletedTickStyle(scheme).mark} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M5 12.5l4.5 4.5L19 7.5" />
          </Svg>
        </View>
        <Text style={[ladderText('pageTitle', scheme), styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="account-deleted-title">
          Your account has been deleted
        </Text>
        <Text style={[text('body'), styles.body, large && styles.bodyLarge]}>Everything you saved in Sovafit is gone. Thanks for training with us.</Text>
        <Pressable
          testID="account-deleted-sign-in"
          onPress={() => void backToSignIn()}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, large && styles.buttonLarge, pressed && styles.pressed]}
        >
          <Text style={[text('button'), styles.buttonLabel, bigLabel(), large && styles.buttonLabelLarge]}>Back to sign in</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.bg },
  column: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center' },
  body: { fontSize: 16, lineHeight: 23, color: palette.text2, textAlign: 'center', maxWidth: 290 },
  // Wider than the drawn 290 pt: "Everything" breaks in two there.
  bodyLarge: { maxWidth: '100%' },
  button: {
    minWidth: 240,
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLarge: { paddingHorizontal: 20, paddingVertical: 12 },
  buttonLabelLarge: { textAlign: 'center' },
  buttonLabel: { fontSize: 17, color: palette.onPrimary },
  pressed: { opacity: pressedOpacity },
});
