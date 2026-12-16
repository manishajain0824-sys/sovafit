import { Pressable, Text, View } from 'react-native';
import { DeltaPill } from './delta-pill';
import { IconBadge } from './icon-badge';
import { KitIcon, type KitIconName } from './kit-icons';
import { OVERLINE, type DeltaKind } from './kit-style';
import { useKit } from './use-kit';

/**
 * [icon] OVERLINE or Title · optional right meta text or pill · chevron. With `onPress` the whole row is one button
 * (44 pt tall at least) and shows the ›.
 */
export function SectionHeader({
  title,
  overline,
  icon,
  meta,
  pill,
  onPress,
  accessibilityLabel,
}: {
  title?: string;
  overline?: string;
  icon?: KitIconName;
  meta?: string;
  pill?: { kind: DeltaKind; label: string; good?: boolean };
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors, space, text } = useKit();
  const row = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44 }}>
      {icon ? <IconBadge name={icon} /> : null}
      <View style={{ flex: 1 }}>
        {overline ? <Text style={[text('caption'), OVERLINE, { color: colors.text2, fontFamily: text('button').fontFamily }]}>{overline}</Text> : null}
        {title ? <Text style={[text('sectionHeading'), { color: colors.text }]}>{title}</Text> : null}
      </View>
      {meta ? <Text style={[text('caption'), { color: colors.text2 }]}>{meta}</Text> : null}
      {pill ? <DeltaPill {...pill} /> : null}
      {onPress ? <KitIcon name="chevron" color={colors.text2} size={20} /> : null}
    </View>
  );
  if (!onPress) return row;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title ?? overline} onPress={onPress}>
      {row}
    </Pressable>
  );
}
