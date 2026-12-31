import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Button } from '@/components/ui';
import { Card } from '@/components/ui/card';
import { softCornerImage } from '@/components/ui/painter-style';
import { Skeleton } from '@/components/ui/skeleton';
import { reportErrorShown } from '@/lib/error-shown';
import { palette, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

/** The boxed message of the shared recipe screens: a picture, a heading, a line and one button. */
export function StateCard({ icon, title, body, button, onPress, testID }: { icon: ReactNode; title: string; body: string; button: string; onPress: () => void; testID: string }) {
  const { scheme } = useTheme();
  return (
    <Card variant="l1" accent testID={testID} style={[styles.state, { backgroundImage: softCornerImage(scheme) }]}>
      <View style={styles.tile} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {icon}
      </View>
      <Text style={[foodText.title, styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {title}
      </Text>
      <Text style={[font(500, 14), styles.body]}>{body}</Text>
      <View style={styles.button}>
        <Button title={button} testID={`${testID}-button`} onPress={onPress} />
      </View>
    </Card>
  );
}

export function NoSignalIcon({ size = 30 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3 3l18 18M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4.5-2.5M19 12.5a10 10 0 0 0-3.5-2.3M2 9a15 15 0 0 1 4-2.5M22 9a15 15 0 0 0-10-4M12 20h.01" />
    </Svg>
  );
}

const NO_SIGNAL = 'No signal. Check your connection and try again.';

/** The amber line while there is no signal. */
export function NoSignalLine() {
  // Counted and read out like ErrorText, which only draws the red kind (VoiceOver has no live regions).
  useEffect(() => {
    reportErrorShown('food_list_failed');
    AccessibilityInfo.announceForAccessibility(NO_SIGNAL);
  }, []);
  return (
    <View style={styles.warning} accessible testID="recipes-offline">
      <Text style={[font(700, 14), styles.warningText]}>{NO_SIGNAL}</Text>
    </View>
  );
}

/** The Shared list while it loads: five cards in grey shapes. */
export function SharedRecipeShapes() {
  return (
    <View style={styles.shapes} accessible accessibilityLabel="Loading" testID="recipes-loading">
      {[0, 1, 2, 3, 4].map((n) => (
        <Card key={n} variant="l1" style={styles.shape}>
          <Skeleton width={64} height={64} radius={14} />
          <View style={styles.lines}>
            <Skeleton width="70%" height={12} />
            <Skeleton width="48%" height={10} />
            <Skeleton width="28%" height={16} radius={8} />
          </View>
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  state: { alignItems: 'center', gap: 10, padding: 20 },
  tile: { width: 66, height: 66, borderRadius: 16, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, lineHeight: 28, textAlign: 'center' },
  body: { color: palette.text2, textAlign: 'center', lineHeight: 20 },
  button: { alignSelf: 'stretch' },
  warning: { borderRadius: 12, padding: 12, backgroundColor: palette.warningBg },
  warningText: { color: palette.warning },
  shapes: { gap: 10 },
  shape: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  lines: { flex: 1, gap: 8 },
});
