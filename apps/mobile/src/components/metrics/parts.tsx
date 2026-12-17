import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Path, Polyline } from 'react-native-svg';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import type { SeriesPoint } from '@caltracker/shared';
import { sparklinePoints } from '@/lib/metrics-view';
import { palette, pressedOpacity, switchOnKnob, switchOnTrack, tintCaption } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

/** Apple Health's heart, as in the approved boards. Decorative. */
export function HeartIcon({ size = 22 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...hidden}>
      <Path
        fill={colors.danger}
        d="M12 21s-7.5-4.6-9.3-9.2C1.4 8.4 3.6 5 7 5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8C19.5 16.4 12 21 12 21z"
      />
    </Svg>
  );
}

/** The heart on a white tile. */
export function HeartTile({ size = 40, tint = palette.bg }: { size?: number; tint?: ColorValue }) {
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 4, backgroundColor: tint }]}>
      <HeartIcon size={size * 0.55} />
    </View>
  );
}

/** A small trend line (decorative; the row reads the change aloud). */
export function Sparkline({ points, width = 96, height = 34 }: { points: readonly SeriesPoint[]; width?: number; height?: number }) {
  const pts = sparklinePoints(points, width, height);
  const { colors } = useTheme();
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} {...hidden}>
      {pts ? <Polyline points={pts} fill="none" stroke={colors.brand} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" /> : null}
    </Svg>
  );
}

/** A labelled on/off row in the app's switch style (ink track and white knob when on; lime is only for creating). */
export function SwitchRow({
  label,
  note,
  on,
  disabled = false,
  unavailableLabel,
  onToggle,
  testID,
  last = false,
  labelMaxScale,
}: {
  label: string;
  /** Caps text scaling where a long word would otherwise break mid-word beside the switch. */
  labelMaxScale?: number;
  note?: string | null;
  on: boolean;
  disabled?: boolean;
  /** A switch that can never be on here (muscle mass): shows this quiet label instead of a switch. */
  unavailableLabel?: string;
  onToggle: () => void;
  testID: string;
  last?: boolean;
}) {
  const { text, space, colors } = useTheme();
  const unavailable = !!unavailableLabel && disabled && !on;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={unavailable ? 'text' : 'switch'}
      accessibilityLabel={note ? `${label}, ${note}` : label}
      accessibilityState={unavailable ? undefined : { checked: on, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [styles.item, { gap: space[3] }, pressed && !disabled && styles.dim]}
    >
      {last ? null : <Divider edge="bottom" />}
      <View style={[styles.flex, { gap: 2 }]}>
        <Text style={text('sectionHeading')} maxFontSizeMultiplier={labelMaxScale}>{label}</Text>
        {note ? <Text style={text('caption')}>{note}</Text> : null}
      </View>
      {unavailable ? (
        <View style={[styles.pill, { backgroundColor: colors.surface }]} {...hidden}>
          <Text style={text('caption')}>{unavailableLabel}</Text>
        </View>
      ) : (
        <SwitchTrack on={on} disabled={disabled} />
      )}
    </Pressable>
  );
}

/** The switch's track and knob alone (decorative: the button around it is the switch). */
export function SwitchTrack({ on, disabled = false }: { on: boolean; disabled?: boolean }) {
  // Unavailable: an empty dashed track with a quiet knob (not the solid dark dot), in Light and Dark.
  const off = disabled && !on;
  return (
    <View style={[styles.track, on ? styles.trackOn : styles.trackOff, off && styles.trackUnavailable]} {...hidden}>
      <View style={[styles.knob, on && styles.knobOn, off && styles.knobUnavailable]} />
    </View>
  );
}

/** A tappable row: icon, title, a line under it, chevron. */
export function LinkRow({
  icon,
  title,
  sub,
  onPress,
  testID,
  tint = palette.drop,
}: {
  icon: ReactNode;
  title: string;
  sub: string;
  onPress: () => void;
  testID: string;
  tint?: ColorValue;
}) {
  const { text, space, radius, refresh, darkRefresh, lift, colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${sub}`}
      onPress={onPress}
      style={({ pressed }) => [styles.link, { gap: space[3], padding: space[3.5], borderRadius: radius.card - 2, backgroundColor: tint }, refresh && styles.linkWarm, refresh && lift(), darkRefresh && lift('outline'), pressed && styles.dim]}
    >
      {icon}
      <View style={styles.flex}>
        <Text style={text('sectionHeading')}>{title}</Text>
        <Text style={[text('caption'), { color: tintCaption }]} testID={`${testID}-sub`}>
          {sub}
        </Text>
      </View>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2.4} strokeLinecap="round" {...hidden}>
        <Path d="M9 5l7 7-7 7" />
      </Svg>
    </Pressable>
  );
}

const TRACK_W = 52;
const TRACK_H = 32;
const KNOB = 22;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 6 },
  dim: { opacity: pressedOpacity },
  link: { flexDirection: 'row', alignItems: 'center', minHeight: 64 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    borderWidth: borderWidth.card,
    borderColor: palette.line,
    justifyContent: 'center',
    paddingHorizontal: 3,
    minWidth: tapTarget.min,
  },
  // Light-theme refresh: link rows (Connect Apple Health…) are warm lifted cards, not the mint tint. The dark refresh
  // keeps the green tint (mockup) with the 1 px #39332E card edge (design review of #182).
  linkWarm: { backgroundColor: palette.card },
  trackOn: { backgroundColor: switchOnTrack, alignItems: 'flex-end' },
  trackOff: { backgroundColor: palette.surface, alignItems: 'flex-start' },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: palette.ink },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  trackUnavailable: { backgroundColor: 'transparent', borderStyle: 'dashed' },
  knobUnavailable: { backgroundColor: palette.line },
  knobOn: { backgroundColor: switchOnKnob },
});
