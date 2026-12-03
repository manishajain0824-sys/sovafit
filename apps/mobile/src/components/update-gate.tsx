import type { ReactNode } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { UPDATE_GATE_COPY, updateButtonLabel, updateStore, type GateConfig } from '@/lib/update-gate';
import { useUpdateGate } from '@/lib/use-update-gate';
import { contentMaxWidth, palette, pressedOpacity, radius, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
// The app icon (the shiny copper owl on its dark tile) at 112 pt (@2x/@3x), rounded by the square below (scripts/generate-logo.ts).
import updateMark from '../../assets/images/update-mark.png';

// The required "update the app" screen, minimal (build 13): the app icon, "Update Sovafit", one line and one
// copper button. It replaces the whole app, signed in or out, and has no way to dismiss it: the only way on is to update.

const MAX_SCALE = 1.6;
const MARK = 112;

/** Renders the app, or the update screen when this build is below the minimum. A failed check never blocks. */
export function UpdateGate({ children }: { children: ReactNode }) {
  const { status, config } = useUpdateGate();
  if (status === 'required' && config) return <UpdateGateScreen config={config} />;
  return <>{children}</>;
}

async function openUpdate(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert(`Open ${updateStore(url)}`, `Open ${url} on this phone to update Sovafit.`);
  }
}

export function UpdateGateScreen({ config }: { config: GateConfig }) {
  const { text, bigLabel } = useTheme();
  const insets = useSafeAreaInsets();
  const buttonLabel = updateButtonLabel(config.updateUrl);
  return (
    <View style={styles.screen} testID="update-gate">
      <ScrollView bounces={false} contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space[6], paddingBottom: insets.bottom + space[6] }]}>
        <View style={styles.column}>
          <View style={styles.mark} accessible accessibilityRole="image" accessibilityLabel="Sovafit">
            <Image source={updateMark} style={styles.markImage} />
          </View>
          <Text style={[text('screenTitle'), styles.headline]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {UPDATE_GATE_COPY.headline}
          </Text>
          <Text style={[text('body'), styles.body]} maxFontSizeMultiplier={MAX_SCALE}>
            {UPDATE_GATE_COPY.body}
          </Text>
          <Pressable
            testID="update-gate-open"
            onPress={() => void openUpdate(config.updateUrl)}
            accessibilityRole="button"
            accessibilityLabel={buttonLabel}
            style={({ pressed }) => [styles.button, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.buttonText, bigLabel()]} maxFontSizeMultiplier={MAX_SCALE}>
              {buttonLabel}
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
  // The app icon, as on the home screen (the image fills the square; its dark tile shows at the rounded corners).
  mark: { width: MARK, height: MARK, borderRadius: 28, backgroundColor: palette.onBrand, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginBottom: space[2] },
  markImage: { width: MARK, height: MARK },
  headline: { fontSize: 32, color: palette.text, textAlign: 'center' },
  body: { color: palette.text2, textAlign: 'center' },
  button: {
    alignSelf: 'stretch',
    marginTop: space[4],
    minHeight: Math.max(buttonMinHeight.phone, tapTarget.min),
    borderRadius: radius.pill,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[6],
  },
  buttonText: { color: palette.onPrimary },
});
