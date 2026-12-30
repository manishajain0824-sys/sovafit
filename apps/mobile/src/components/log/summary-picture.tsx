import type { SummaryView } from '@caltracker/shared';
import { forwardRef } from 'react';
import { StyleSheet, Text, View, type HostInstance } from 'react-native';
import { colors, groupSpace } from '@caltracker/design-tokens';
import { Logo } from '@/components/ui/logo';
import { ladderText } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { SummaryResult, type SummaryAmrap } from './summary-result';

/** The saved picture's width in points; it is as tall as what is on it. */
const PICTURE_WIDTH = 420;
/** A picture reads the same whatever the phone's text size. */
const fixed = { maxFontSizeMultiplier: 1 } as const;

/**
 * The picture "Save as image" puts in the photo library (app theme): logo, "Workout summary", the workout's name, its
 * date, sets and minutes, then the summary's cards. Nothing about skipped sets or what the client told the coach.
 * Rendered off screen; `onReady` says it has been laid out.
 */
export const SummaryPicture = forwardRef<HostInstance, { name: string; line: string; view: SummaryView; amrap?: SummaryAmrap; onReady?: () => void }>(function SummaryPicture(
  { name, line, view, amrap, onReady },
  ref,
) {
  const { scheme } = useTheme();
  return (
    <View ref={ref} collapsable={false} onLayout={onReady} testID="summary-picture" style={[styles.picture, { backgroundColor: colors[scheme].bg, gap: groupSpace.betweenCards }]}>
      <View style={styles.brand}>
        <Logo height={22} />
        <Text style={ladderText('meta', scheme)} {...fixed}>Workout summary</Text>
      </View>
      <View>
        <Text style={ladderText('heroValue', scheme)} {...fixed}>{name}</Text>
        <Text style={ladderText('meta', scheme)} {...fixed}>{line}</Text>
      </View>
      <SummaryResult view={view} amrap={amrap} still />
    </View>
  );
});

const styles = StyleSheet.create({
  picture: { width: PICTURE_WIDTH, paddingTop: 22, paddingHorizontal: 18, paddingBottom: 20 },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
