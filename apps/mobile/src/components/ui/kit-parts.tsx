import type { ReactNode } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { type PillVariant } from '@caltracker/design-tokens';
import { PlusIcon } from '@/components/today/icons';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '../../lib/use-large-text';
import { addPillLargeStyle } from '../../lib/large-text';
import { addPillStyle, chipStyle, iconButtonStyle, iconTileStyle, ladderText, pillStyle, sectionLabelSpacing, sectionRuleStyle, segmentStyle, segmentTrackStyle } from './painter-style';

/** The hairline after a section label (rule 29): decorative, reaches the card edge. */
function SectionRule() {
  const { scheme } = useTheme();
  const r = sectionRuleStyle(scheme);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={r.box}>
      <View style={r.strong} />
      <View style={r.soft} />
    </View>
  );
}

/** Section label (rule 26): small caps text2, no rule line; the space around it does the separating. `link` is the optional right-side action (13/800, 44 hit). `rule={false}`: the words alone, without the hairline after them. */
export function SectionLabel({ children, link, onLink, testID, rule = true, maxScale }: { children: string; rule?: boolean; link?: string; onLink?: () => void; testID?: string; maxScale?: number }) {
  const { scheme } = useTheme();
  return (
    <View testID={testID} style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, sectionLabelSpacing]}>
      <Text accessibilityRole="header" style={ladderText('sectionLabel', scheme)} {...(maxScale ? { maxFontSizeMultiplier: maxScale } : {})}>
        {children}
      </Text>
      {rule ? <SectionRule /> : null}
      {link && onLink ? (
        <Pressable accessibilityRole="link" onPress={onLink} hitSlop={12} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={ladderText('link', scheme)}>{link}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Pill (rule 21): 34 visual, 44 hit area. neutral / action / saved. Without `onPress` it is a plain label. */
export function Pill({ label, variant = 'neutral', onPress, icon, accessibilityLabel, accessibilityHint, testID, style, maxScale }: { maxScale?: number; label: string; variant?: PillVariant; onPress?: () => void; icon?: ReactNode; accessibilityLabel?: string; accessibilityHint?: string; testID?: string; style?: StyleProp<ViewStyle> }) {
  const { scheme } = useTheme();
  const s = pillStyle(variant, scheme);
  const body = (
    <>
      {icon}
      <Text style={s.text} {...(maxScale ? { maxFontSizeMultiplier: maxScale } : {})}>{label}</Text>
    </>
  );
  if (!onPress) return <View testID={testID} style={[s.box, style]}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityHint={accessibilityHint} onPress={onPress} hitSlop={s.hitSlop} style={({ pressed }) => [s.box, style, pressed && { opacity: pressedOpacity }]}>
      {body}
    </Pressable>
  );
}

/** Chip: a small capsule label; with `onPress` it is a toggle (`selected`). */
export function Chip({ label, selected = false, onPress, accessibilityLabel, testID }: { label: string; selected?: boolean; onPress?: () => void; accessibilityLabel?: string; testID?: string }) {
  const { scheme } = useTheme();
  const s = chipStyle(selected, scheme);
  if (!onPress) return <View testID={testID} style={s.box}><Text style={s.text}>{label}</Text></View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} hitSlop={s.hitSlop} style={({ pressed }) => [s.box, pressed && { opacity: pressedOpacity }]}>
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
}

/** The 40 px tinted tile that holds an icon (give the icon `colors.primary`). */
export function IconTile({ children, testID }: { children: ReactNode; testID?: string }) {
  const { scheme } = useTheme();
  return <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={iconTileStyle(scheme)}>{children}</View>;
}

/** A round 36 px icon button with a 44 px hit area. The label is required: an icon alone says nothing to VoiceOver. */
export function IconButton({ children, onPress, accessibilityLabel, testID }: { children: ReactNode; onPress: () => void; accessibilityLabel: string; testID?: string }) {
  const { scheme } = useTheme();
  const s = iconButtonStyle(scheme);
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} hitSlop={s.hitSlop} style={({ pressed }) => [s.box, pressed && { opacity: pressedOpacity }]}>
      {children}
    </Pressable>
  );
}

/** Segmented control: equal options on a track, the selected one filled with primary. */
export function Segment<T extends string>({ options, value, onChange, testID, hug = false }: { options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (v: T) => void; testID?: string; hug?: boolean }) {
  const { scheme } = useTheme();
  return (
    <View testID={testID} accessibilityRole="tablist" style={segmentTrackStyle(scheme)}>
      {options.map((o) => {
        const selected = o.value === value;
        const s = segmentStyle(selected, scheme, hug);
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={o.label} onPress={() => onChange(o.value)} style={s.box}>
            <Text style={s.text}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The one Add button (rule 28): a 44 px filled primary pill with a leading plus. Never outlined, never smaller or text-only. `label` is the visible word(s), e.g. "Add meal". */
export function AddPill({ label, onPress, accessibilityLabel, accessibilityHint, testID, disabled = false, style, 'ph-label': phLabel }: { label: string; onPress: () => void; accessibilityLabel?: string; accessibilityHint?: string; testID?: string; disabled?: boolean; style?: StyleProp<ViewStyle>; 'ph-label'?: string }) {
  const { scheme, colors } = useTheme();
  const s = addPillStyle(scheme);
  const large = useLargeText();
  return (
    <Pressable
      {...(phLabel ? { 'ph-label': phLabel } : null)}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={disabled ? { disabled } : undefined}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.box, addPillLargeStyle(large), style, pressed && { opacity: pressedOpacity }]}
    >
      <PlusIcon color={colors.onPrimary} size={16} />
      <Text style={[s.text, large && { flexShrink: 1, textAlign: 'center' }]}>{label}</Text>
    </Pressable>
  );
}
