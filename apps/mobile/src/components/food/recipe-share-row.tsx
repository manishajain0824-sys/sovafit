import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ErrorText } from '@/components/ui';
import { accentTint } from '@/lib/recipe-look';
import { useLargeText } from '@/lib/use-large-text';
import type { ShareRow } from '@/lib/recipe-share-logic';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { ChevronIcon, InfoIcon, RefreshIcon, ShareIcon, TickMark } from './icons';

/**
 * Sharing, inside my recipe's top card (drawings 1, 3, 4, 26, 33, 34, 37, 38). At the accessibility text sizes the
 * icons go and the buttons sit one under another, so no word is ever broken.
 */
export function RecipeShareRow({ row, busy, onShare, onUpdate, onStop }: { row: ShareRow; busy: boolean; onShare: () => void; onUpdate: () => void; onStop: () => void }) {
  const large = useLargeText();
  const { scheme, colors } = useTheme();
  const off = row.why !== null;
  const stop = row.stopLabel ? <Pill label={row.stopLabel} testID="recipe-share-stop" onPress={onStop} disabled={off || busy} /> : null;
  const words = (
    <View style={[styles.words, large && styles.wordsLarge]}>
      <Text style={font(800, 14)}>{row.title}</Text>
      <Text style={[font(500, 13), foodText.muted]}>{row.sub}</Text>
    </View>
  );
  const icon = large ? null : (
    <View style={[styles.tile, row.kind === 'shared' && styles.tileDone]}>
      {row.kind === 'share' ? <ShareIcon size={18} color={colors.primary} /> : null}
      {row.kind === 'shared' ? <TickMark size={18} color={palette.successText} /> : null}
      {row.kind === 'changed' ? <RefreshIcon size={18} color={colors.primary} /> : null}
      {row.kind === 'removed' ? <InfoIcon size={18} /> : null}
    </View>
  );
  const why = row.why ? (
    <Text style={font(700, 13)} testID="recipe-share-why">
      {row.why}
    </Text>
  ) : null;

  if (row.kind === 'share') {
    return (
      <Pressable
        testID="recipe-share"
        accessibilityRole="button"
        accessibilityState={{ disabled: off }}
        onPress={onShare}
        disabled={off}
        style={({ pressed }) => [styles.box, accentTint(scheme, colors, 0.12), pressed && { opacity: pressedOpacity }]}
      >
        <View style={[styles.head, off && styles.off]}>
          {icon}
          {words}
          {large ? null : <ChevronIcon size={18} color={colors.primary} />}
        </View>
        {why}
      </Pressable>
    );
  }

  return (
    <View style={styles.box} testID={`recipe-share-${row.kind}`}>
      <View style={[styles.head, large && styles.column, off && styles.off]}>
        {icon}
        {words}
        {row.kind === 'shared' ? stop : null}
      </View>
      {row.error ? (
        <ErrorText testID="recipe-share-error" code={row.kind === 'shared' || row.updateLabel === 'Update shared recipe' ? 'recipe_unshare_failed' : 'recipe_share_failed'} icon={<InfoIcon size={18} color={palette.error} />}>
          {row.error}
        </ErrorText>
      ) : null}
      {row.kind === 'changed' && row.updateLabel ? (
        <View style={[styles.two, large && styles.column, off && styles.off]}>
          <Pill label={row.updateLabel} testID="recipe-share-update" onPress={onUpdate} disabled={off || busy} tint={accentTint(scheme, colors, 0.13)} icon={<RefreshIcon size={16} color={colors.primary} />} wide={!large} />
          {stop}
        </View>
      ) : null}
      {why}
    </View>
  );
}

function Pill({ label, onPress, disabled, testID, tint, icon, wide }: { label: string; onPress: () => void; disabled: boolean; testID: string; tint?: ReturnType<typeof accentTint>; icon?: ReactNode; wide?: boolean }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.pill, tint, wide && styles.wide, pressed && { opacity: pressedOpacity }]}
    >
      {icon}
      <Text style={[font(800, 13), styles.pillText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: palette.line, borderRadius: 14, padding: 10, gap: 9 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  column: { flexDirection: 'column', alignItems: 'stretch' },
  off: { opacity: 0.5 },
  words: { flex: 1 },
  // In a column, flex: 1 would give the words no height of their own.
  wordsLarge: { flex: 0 },
  tile: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: palette.divider, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  tileDone: { backgroundColor: palette.successBg, borderColor: palette.successBg },
  two: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 44, borderRadius: 999, borderWidth: 1.5, borderColor: palette.line, paddingHorizontal: 14, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pillText: { flexShrink: 1, textAlign: 'center' },
  wide: { flexGrow: 1 },
});
