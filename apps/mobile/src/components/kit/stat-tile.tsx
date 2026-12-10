import { Text, View } from 'react-native';
import { Card } from './card';
import { IconBadge } from './icon-badge';
import type { KitIconName } from './kit-icons';
import { useKit } from './use-kit';

/** An inset tile: 20 px copper icon, a big number (bold sans) and its label. Compact tiles in a grid (Consistency, You). */
export function StatTile({ icon, value, label, unit, testID }: { icon?: KitIconName; value: string; label: string; unit?: string; testID?: string }) {
  const { colors, text, space } = useKit();
  return (
    <Card variant="inset" testID={testID} style={{ flex: 1, minWidth: 140 }}>
      <View accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`} style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          {icon ? <IconBadge name={icon} inline /> : null}
          <Text style={[text('caption'), { color: colors.text2, flexShrink: 1 }]}>{label}</Text>
        </View>
        <Text style={[text('bigNumber'), { color: colors.text, fontFamily: text('button').fontFamily }]}>
          {value}
          {unit ? <Text style={[text('caption'), { color: colors.text2 }]}> {unit}</Text> : null}
        </Text>
      </View>
    </Card>
  );
}
