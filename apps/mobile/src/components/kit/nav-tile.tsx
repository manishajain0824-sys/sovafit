import { Text, View } from 'react-native';
import { Card } from './card';
import { IconBadge } from './icon-badge';
import { KitIcon, type KitIconName } from './kit-icons';
import { useKit } from './use-kit';

/** A 2-column "go to" tile (You tab): icon badge, title, one-line summary and a chevron. The whole tile is one button. */
export function NavTile({ icon, title, summary, onPress, testID }: { icon: KitIconName; title: string; summary?: string; onPress: () => void; testID?: string }) {
  const { colors, text, space } = useKit();
  return (
    <Card testID={testID} onPress={onPress} accessibilityLabel={summary ? `${title}, ${summary}` : title} style={{ flex: 1, minWidth: 140, minHeight: 44 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <IconBadge name={icon} />
        <KitIcon name="chevron" color={colors.text2} size={20} />
      </View>
      <View style={{ gap: space[1] }}>
        <Text style={[text('sectionHeading'), { color: colors.text }]}>{title}</Text>
        {summary ? <Text style={[text('caption'), { color: colors.text2 }]}>{summary}</Text> : null}
      </View>
    </Card>
  );
}
