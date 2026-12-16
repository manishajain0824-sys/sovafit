import { View } from 'react-native';
import { badgeStyle, ICON_COPPER } from './kit-style';
import { KitIcon, type KitIconName } from './kit-icons';

/** A copper line icon: in the 40 px rounded-square tint badge (chart and metric cards), or `inline` at 20 px (compact tiles). */
export function IconBadge({ name, inline = false }: { name: KitIconName; inline?: boolean }) {
  return (
    <View style={badgeStyle(inline)}>
      <KitIcon name={name} color={ICON_COPPER} size={inline ? 20 : undefined} />
    </View>
  );
}
