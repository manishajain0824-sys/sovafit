// An exercise's plan as one line with its warm-ups and drops tagged (approved Preview board, 2026-11-19):
// "[W] 20 kg × 10 · then 3 × 8 at 60 kg [↓ Drop] 25 kg to failure". Every set shows, so the line agrees with the set
// count on Today, the preview and the logger.
import { Fragment } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import type { PlanPart } from '@/lib/workouts-plan';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export function PlanLine({
  parts,
  testID,
  extras = [],
  style,
}: {
  parts: readonly PlanPart[];
  testID?: string;
  /** Words after the plan on the same line (the compact preview's "each side", "Rest 1:30"). */
  extras?: readonly string[];
  /** Overrides the body text (the compact preview's secondary text). */
  style?: StyleProp<TextStyle>;
}) {
  const { text } = useTheme();
  if (parts.length === 0) return null;
  return (
    <Text testID={testID} style={[text('body'), style]}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 ? (p.kind === 'drop' ? ' ' : ' · ') : null}
          {p.kind === 'warmup' ? <Text style={styles.tag}>{' W '}</Text> : null}
          {p.kind === 'drop' ? <Text style={styles.tag}>{' ↓ Drop '}</Text> : null}
          {p.kind === 'work' ? p.text : ` ${p.text}`}
        </Fragment>
      ))}
      {extras.map((x) => ` · ${x}`).join('')}
    </Text>
  );
}

const styles = StyleSheet.create({
  tag: { fontFamily: fontFamilyFor('sans', 800), backgroundColor: palette.surface, color: palette.ink },
});
