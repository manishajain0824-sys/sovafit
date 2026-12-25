import type { ReactNode } from 'react';
import { Children, Fragment, isValidElement } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { foodChipStyle, foodHeroStyle, groupListStyle } from '@/components/ui/painter-food';
import { addPillStyle, pillStyle, sectionRuleStyle, skeletonStyle } from '@/components/ui/painter-style';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { PlusMark } from './meal-type-icon';
import { BookmarkIcon, HeartIcon } from './icons';

/** Chip with the painter look (rule 21): selected = filled primary. Keeps each screen's testID and a11y state. */
export function FoodChip({ label, selected, onPress, testID, accessibilityLabel, compact = false, tight = false, icon }: { label: string; selected: boolean; onPress: () => void; testID?: string; accessibilityLabel?: string; compact?: boolean; tight?: boolean; icon?: 'heart' | 'bookmark' }) {
  const { scheme } = useTheme();
  const s = foodChipStyle(selected, scheme);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected }} testID={testID} style={({ pressed }) => [s.box, compact && { paddingHorizontal: tight ? 6 : 10 }, pressed && { opacity: pressedOpacity }]}>
      {icon ? (
        <View style={[styles.chipInner, tight && { gap: 3 }]}>
          {icon === 'bookmark' ? <BookmarkIcon size={13} color={s.text.color} /> : <HeartIcon size={13} color={s.text.color} />}
          <Text style={[font(700, compact ? 14 : 15), s.text]} maxFontSizeMultiplier={1.4} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {label}
          </Text>
        </View>
      ) : (
        <Text style={[font(700, compact ? 14 : 15), s.text]} maxFontSizeMultiplier={1.4} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** The radius just inside a card's border. */
const insideRadius = (card: ViewStyle) => Math.max(0, Number(card.borderRadius ?? 0) - Number(card.borderWidth ?? 0));

/** Section label (rule 26) with the rule-29 hairline after it. */
export function FoodSectionLabel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { scheme } = useTheme();
  const rule = sectionRuleStyle(scheme);
  return (
    <View style={[styles.labelRow, style]}>
      <Text style={foodText.overline} accessibilityRole="header">
        {children}
      </Text>
      <View style={rule.box} accessibilityElementsHidden importantForAccessibility="no">
        <View style={rule.strong} />
        <View style={rule.soft} />
      </View>
    </View>
  );
}

/** A grouped list: one card, the rows inside it separated by hairlines (rules 14, 26). */
/** `insetRight` stops the row dividers short of the card's right edge too (the add sheet, board 3). */
/** A child with `noLineAbove` (the search steps) gets no separator above it. */
export function FoodGroup({ children, style, testID, insetRight = false, clip = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string; insetRight?: boolean; clip?: boolean }) {
  const { scheme } = useTheme();
  const g = groupListStyle(scheme);
  const rows = Children.toArray(children).map((r, i) => (
    <Fragment key={i}>
      {i > 0 && !(isValidElement<{ noLineAbove?: boolean }>(r) && r.props.noLineAbove) ? <View style={[g.separator, insetRight && { marginRight: g.separator.marginLeft }]} /> : null}
      {r}
    </Fragment>
  ));
  return (
    <View style={[g.card, style]} testID={testID}>
      {/* `clip` (rows that swipe): the card's own corners cut the first and last row. Inside, so the shadow stays. */}
      {clip ? <View style={{ borderRadius: insideRadius(g.card), overflow: 'hidden' }}>{rows}</View> : rows}
    </View>
  );
}

/** A hero card for the screen's key numbers (rule 27): hero border, corner glow, sh-lg. */
export function FoodHero({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { scheme } = useTheme();
  return (
    <View style={[foodHeroStyle(scheme), style]} testID={testID}>
      {children}
    </View>
  );
}

/** Loading skeleton (plan section 6): `rows` grey bars instead of a spinner. */
export function FoodSkeleton({ rows = 3, testID }: { rows?: number; testID?: string }) {
  const { scheme } = useTheme();
  return (
    <View style={styles.skeleton} accessible accessibilityLabel="Loading" testID={testID}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={skeletonStyle(scheme, i === rows - 1 ? '60%' : '100%', 16)} />
      ))}
    </View>
  );
}

/** Pill (rule 21) for the action rows: neutral, or `add` = the filled "+ Add ..." pill (rule 28, `.btn-add`). */
export function FoodPill({ title, onPress, testID, ph, disabled = false, add = false, icon, label }: { title: string; onPress: () => void; testID: string; ph?: string; disabled?: boolean; add?: boolean; icon?: ReactNode; label?: string }) {
  const { scheme } = useTheme();
  const s = add ? addPillStyle(scheme) : pillStyle('neutral', scheme);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled }}
      testID={testID}
      ph-label={ph}
      hitSlop={s.hitSlop}
      style={({ pressed }) => [s.box, add && styles.addMin, (pressed || disabled) && { opacity: pressedOpacity }]}
    >
      {add ? <PlusMark /> : icon}
      <Text style={s.text} maxFontSizeMultiplier={1.4} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Favorites rows: a "+" drawn as the same 28 pt outlined circle as the heart (44 pt tap area), the same distance from the row edge. */
export function FoodSmallPlusButton({ onPress, label, testID, disabled = false, busy = false, ph }: { onPress: () => void; label: string; testID: string; disabled?: boolean; busy?: boolean; ph?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      ph-label={ph}
      style={({ pressed }) => [styles.heart, { borderColor: palette.copperText }, (pressed || disabled || busy) && { opacity: pressedOpacity }]}
    >
      <PlusMark size={14} color={palette.copperText} />
    </Pressable>
  );
}

/** The "+" that logs or adds at once: the one "+" style on the Food tab (the outlined 28 pt circle, 44 pt tap area), same as FoodSmallPlusButton. */
export function FoodPlusButton(props: { onPress: () => void; label: string; testID: string; disabled?: boolean; busy?: boolean; ph?: string }) {
  return <FoodSmallPlusButton {...props} />;
}

/** The heart at the left of a food row (Favorites): an outlined 28 pt circle (44 pt tap area), copper heart and edge when it is a favorite, grey when not. Same distance from the row edge as the "+", so the two never get mixed up. */
export function FoodHeartButton({ on, onPress, name, testID, disabled = false }: { on: boolean; onPress: () => void; name: string; testID: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={on ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
      accessibilityState={{ selected: on, disabled }}
      testID={testID}
      hitSlop={8}
      style={({ pressed }) => [styles.heart, { borderColor: on ? palette.copperText : palette.divider }, (pressed || disabled) && { opacity: pressedOpacity }]}
    >
      <HeartIcon size={14} filled={on} color={on ? palette.copperText : palette.text2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heart: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  addMin: { minHeight: 44 },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  skeleton: { gap: 10, paddingVertical: 8 },
});
