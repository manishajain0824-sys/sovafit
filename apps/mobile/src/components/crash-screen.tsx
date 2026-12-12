import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { reportAppError } from '@/lib/error-reporting';
import { contentMaxWidth, palette, pressedOpacity, radius, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const MAX_SCALE = 1.6;

export const CRASH_COPY = {
  headline: 'Something went wrong',
  body: 'Sovafit hit a problem on this screen. Try again, or restart the app.',
  retry: 'Try again',
  restart: 'Restart Sovafit',
} as const;

async function restart(retry: () => void) {
  try {
    if (Updates.isEnabled) {
      await Updates.reloadAsync();
      return;
    }
  } catch {
    // fall through
  }
  retry();
}

/**
 * The friendly screen shown when the app crashed while drawing (expo-router's root ErrorBoundary). Uses no app state
 * (session, fonts, providers may be what broke), reports the crash once, and offers a retry or a restart.
 */
export function CrashScreen({ error, retry }: { error: Error; retry: () => void }) {
  const { text, bigLabel } = useTheme();
  useEffect(() => {
    reportAppError(error, 'app:boundary');
  }, [error]);
  return (
    <View style={styles.screen} testID="crash-screen">
      <ScrollView bounces={false} contentContainerStyle={styles.scroll}>
        <View style={styles.column}>
          <Text style={[text('screenTitle'), styles.headline]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {CRASH_COPY.headline}
          </Text>
          <Text style={[text('body'), styles.body]} maxFontSizeMultiplier={MAX_SCALE}>
            {CRASH_COPY.body}
          </Text>
          <Pressable
            testID="crash-retry"
            onPress={retry}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.buttonText, bigLabel()]} maxFontSizeMultiplier={MAX_SCALE}>
              {CRASH_COPY.retry}
            </Text>
          </Pressable>
          <Pressable
            testID="crash-restart"
            onPress={() => void restart(retry)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.secondary, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.secondaryText]} maxFontSizeMultiplier={MAX_SCALE}>
              {CRASH_COPY.restart}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space[6], paddingVertical: space[8] },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', alignItems: 'center', gap: space[4] },
  headline: { color: palette.text, textAlign: 'center' },
  body: { color: palette.text2, textAlign: 'center' },
  button: {
    alignSelf: 'stretch',
    marginTop: space[4],
    minHeight: Math.max(buttonMinHeight.phone, tapTarget.min),
    borderRadius: radius.pill,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: palette.onPrimary },
  secondary: {
    alignSelf: 'stretch',
    minHeight: Math.max(buttonMinHeight.phone, tapTarget.min),
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: palette.copperText },
});
