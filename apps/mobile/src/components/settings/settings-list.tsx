import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { ACCOUNT_ROW_MIN, accountGroupTitle, accountListCard } from '@/components/ui/painter-account';
import { ChevronIcon } from './icons';

/**
 * Profile's lists (TH7): a small uppercase group title, then a card of rows with dividers between them, the whole row
 * tappable, a secondary-text value and a chevron on the right.
 */
export function SettingsGroup({ title, children, testID, maxScale, hero = false }: { title: string; children: ReactNode; testID?: string; maxScale?: number; /** The hero card: accent border, larger shadow and the corner glow. */ hero?: boolean }) {
  const { scheme } = useTheme();
  return (
    <View testID={testID}>
      <Text style={accountGroupTitle(scheme)} accessibilityRole="header" maxFontSizeMultiplier={maxScale}>
        {title}
      </Text>
      <View style={accountListCard(scheme, hero)}>
        <View style={styles.inner}>{children}</View>
      </View>
    </View>
  );
}

export function SettingsRow({
  label,
  value,
  onPress,
  testID,
  danger = false,
  accessory,
  dimmed = false,
}: {
  label: string;
  value?: string | null;
  /** Without it the row is plain text (the version). */
  onPress?: () => void;
  testID: string;
  danger?: boolean;
  /** Shown instead of the value and chevron (the kg / lb switch). */
  accessory?: ReactNode;
  dimmed?: boolean;
}) {
  const { text, space } = useTheme();
  const body = (
    <>
      <Text style={[text('sectionHeading'), styles.label, danger && styles.danger, dimmed && styles.dim]}>{label}</Text>
      {accessory ?? (
        <>
          {value ? (
            <Text style={[text('body'), styles.value, dimmed && styles.dim]} testID={`${testID}-value`}>
              {value}
            </Text>
          ) : null}
          {onPress ? <ChevronIcon size={16} /> : null}
        </>
      )}
    </>
  );
  const frame = [styles.row, { gap: space[3], paddingHorizontal: space[3] }];
  if (!onPress) {
    return (
      <View style={frame} testID={testID} accessible={!accessory} accessibilityLabel={value ? `${label}, ${value}` : label}>
        {body}
        <Divider inset={space[3]} />
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [...frame, pressed && styles.pressed]}
    >
      {body}
      <Divider inset={space[3]} />
    </Pressable>
  );
}

/** The grey circle ‹ that goes back exactly one step (the Patterns board), or to `fallback` when there is nothing behind. */
export function BackCircle({ label, fallback, testID }: { label: string; fallback: Href; testID: string }) {
  // The app's one back control (grey circle ‹), so Settings pages look like every other page.
  return <BackButton testID={testID} accessibilityLabel={label} fallback={fallback} />;
}

import { BackButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';

const styles = StyleSheet.create({
  // The card of rows (accountListCard); each row draws the divider under it and the last one is tucked under the card's edge.
  inner: { marginBottom: -1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ACCOUNT_ROW_MIN },
  label: { flex: 1, fontSize: 16 },
  value: { color: palette.text2 },
  danger: { color: palette.error },
  dim: { opacity: 0.55 },
  pressed: { opacity: pressedOpacity },
});
