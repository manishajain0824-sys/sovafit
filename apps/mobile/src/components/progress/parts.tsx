import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { Button, Card, ErrorText, OfflineTitle } from '@/components/ui';
import { PROGRESS_LOAD_FAILED } from '@/lib/body-api';
import { androidFitProps } from '@/lib/android-layout';
import { stackedFill, titleFit } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { palette, pressedOpacity, white, TITLE_MAX_SCALE, segmentOnFill, segmentOnText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { ChevronIcon } from '@/components/ui/icons';
import { fontFamilyFor } from '@/theme/fonts';
import { segmentStyle, segmentTrackStyle } from '@/components/ui/painter-style';

/** A You-tab section's top row: a round back button (to the You tab, route /progress), the title, and an optional action on the right. */
export function SectionHeader({
  title,
  right,
  backTestID = 'section-back',
  backLabel = 'Back to You',
  offline = false,
}: {
  title: string;
  right?: ReactNode;
  backTestID?: string;
  backLabel?: string;
  /** The grey Offline pill beside the title while the screen shows its saved copy. */
  offline?: boolean;
}) {
  const { text, space } = useTheme();
  const router = useRouter();
  const large = useLargeText();
  return (
    <View style={[styles.header, { gap: space[2] }]}>
      <Pressable
        testID={backTestID}
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/progress'))}
        style={({ pressed }) => [styles.back, pressed && { opacity: pressedOpacity }]}
      >
        <ChevronIcon direction="left" />
      </Pressable>
      <View style={styles.flex}>
        <OfflineTitle offline={offline}>
          <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} {...titleFit(title, large)}>
            {title}
          </Text>
        </OfflineTitle>
      </View>
      {right}
    </View>
  );
}

/** A row of choices where one is on (time ranges, periods). Each is at least 44 pt tall. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  testIDPrefix,
  kit = false,
  fit = false,
}: {
  /** `icon` (painter look only) sits before the label, in the label's colour. */
  options: readonly { key: K; label: string; icon?: (color: ColorValue) => ReactNode }[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  testIDPrefix: string;
  /** Painter look: a track with a primary-filled selected option (P9). */
  kit?: boolean;
  /** One line per label, shrinking to fit and capped at 1.3x text size (opt-in: used by the add-food sheet's Saved segments). */
  fit?: boolean;
}) {
  const { text, radius, space, refresh, lift, scheme } = useTheme();
  const large = useLargeText();
  const { fontScale } = useWindowDimensions();
  if (kit) {
    return (
      <View accessibilityRole="tablist" accessibilityLabel={label} style={segmentTrackStyle(scheme)}>
        {options.map((o) => {
          const on = o.key === value;
          const s = segmentStyle(on, scheme);
          // At the largest text sizes the words need the whole segment: an icon beside them ends up on top of them.
          const icon = large ? undefined : o.icon;
          const androidFit = androidFitProps(Platform.OS, fontScale);
          return (
            <Pressable key={o.key} testID={`${testIDPrefix}-${o.key}`} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.key)} style={({ pressed }) => [s.box, icon && styles.iconed, androidFit && styles.androidBox, pressed && { opacity: pressedOpacity }]}>
              {icon?.(s.text.color!)}
              <Text style={[s.text, androidFit && styles.androidText]} {...(fit ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75, maxFontSizeMultiplier: 1.3 } : {})} {...androidFit}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.segments, refresh && styles.segmentsRefresh, { borderRadius: radius.input, padding: space[1] }, lift('outline')]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`${testIDPrefix}-${o.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            style={({ pressed }) => [styles.segment, { borderRadius: radius.input - 2 }, on && [styles.segmentOn, lift('segment')], pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('sectionHeading'), on && styles.segmentOnText]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type StatTone = 'card' | 'ink' | 'surface' | 'bg';

/** A small number with a label under it ("3/4" / "workouts"). One element for VoiceOver. */
export function StatBox({ value, label, sub, tone = 'surface', testID, kit = false, stacked = false }: { value: string; label: string; sub?: string | null; tone?: StatTone; testID?: string; /** In a row that stacks at large text: the box keeps its own height and takes the full width. */ stacked?: boolean; /** Painter look: a small tile card (P9). */ kit?: boolean }) {
  const { text, radius, space } = useTheme();
  const onInk = tone === 'ink';
  if (kit) {
    return (
      <View testID={testID} accessible accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ''}`} style={[styles.stat, stackedFill(stacked)]}>
        <Card variant="tile" style={styles.kitTile}>
          <Text style={text('bigNumber')} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Text>
          <Text style={[text('sectionHeading'), styles.small]}>{label}</Text>
          {sub ? <Text style={[text('sectionHeading'), styles.small]}>{sub}</Text> : null}
        </Card>
      </View>
    );
  }
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ''}`}
      style={[
        styles.stat,
        { borderRadius: radius.input + 2, padding: space[2.5], backgroundColor: palette[tone] },
        (tone === 'card' || tone === 'bg') && styles.inked,
        stackedFill(stacked),
      ]}
    >
      <Text style={[text('bigNumber'), onInk && styles.onText]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[text('sectionHeading'), styles.small, onInk && styles.onText]}>{label}</Text>
      {sub ? <Text style={[text('sectionHeading'), styles.small, onInk && styles.onText]}>{sub}</Text> : null}
    </View>
  );
}

/** A bordered card (ink border), as in the Progress mockups. */
export function InkCard({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { radius, space, lift } = useTheme();
  return (
    <View testID={testID} style={[styles.inkCard, { borderRadius: radius.card, padding: space[4], gap: space[2] }, lift(), style]}>
      {children}
    </View>
  );
}

/** Small bold capitals ("ESTIMATED MAX"). */
export function Overline({ children }: { children: string }) {
  const { text } = useTheme();
  return (
    <Text style={[text('sectionHeading'), styles.overline]} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** Shown until something is on screen: a spinner while loading, or what went wrong and Try again when offline with no saved copy. */
export function LoadState({ status, hasData, onRetry, busy }: { status: 'loading' | 'ready' | 'offline'; hasData: boolean; onRetry: () => void; busy: boolean }) {
  const { space } = useTheme();
  if (hasData) return null;
  if (status === 'offline') {
    return (
      <View style={{ gap: space[2] }} testID="progress-load-error">
        <ErrorText code="progress_load_failed">{PROGRESS_LOAD_FAILED}</ErrorText>
        <Button variant="secondary" title="Try again" onPress={onRetry} busy={busy} />
      </View>
    );
  }
  return status === 'loading' ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null;
}

const styles = StyleSheet.create({
  iconed: { flexDirection: 'row', gap: 6 },
  // Android at bigger text: the words stay inside the pill and shrink to fit ("From coach", 31 Dec walk).
  androidBox: { paddingHorizontal: 6 },
  androidText: { flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  back: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', backgroundColor: palette.surface },
  segment: { flex: 1, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  // Selected = white pill with an ink border (UI rules §2.3), not a black fill.
  segmentOn: { backgroundColor: segmentOnFill },
  // Light-theme refresh: the track is the card colour with a hairline, so it reads on the page.
  segmentsRefresh: { backgroundColor: palette.card },
  segmentOnText: { color: segmentOnText, fontFamily: fontFamilyFor('sans', 800) },
  onText: { color: white },
  stat: { flex: 1, minWidth: 0 },
  inked: { borderWidth: borderWidth.card, borderColor: palette.line },
  small: { fontSize: 12 },
  kitTile: { flex: 1, gap: 2 },
  inkCard: { backgroundColor: palette.card },
  overline: { textTransform: 'uppercase', letterSpacing: 0.6, fontSize: 13 },
});
