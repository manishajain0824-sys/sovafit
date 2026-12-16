import { Pressable, Text, View } from 'react-native';
import { colors, tapTarget } from '@caltracker/design-tokens';
import { ChevronIcon } from '@/components/ui/icons';
import { ladderText, sectionLabelSpacing } from '@/components/ui/painter-style';
import { groupHeaderLabel } from '@/lib/metric-groups-state';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * A Metrics group heading: like the You tab section labels (sectionLabel ladder role, text2, sectionLabelSpacing), with
 * "N metrics" and a chevron on the right. The whole row is the button (44 pt minimum). No animation, so reduce-motion is moot.
 */
export function MetricGroupHeader({ id, title, count, expanded, onToggle }: { id: string; title: string; count: number; expanded: boolean; onToggle: () => void }) {
  const { scheme } = useTheme();
  return (
    <Pressable
      testID={`metric-group-${id}`}
      accessibilityRole="button"
      accessibilityLabel={groupHeaderLabel(title, count, expanded)}
      accessibilityState={{ expanded }}
      onPress={onToggle}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: tapTarget.min }, sectionLabelSpacing, pressed && { opacity: pressedOpacity }]}
    >
      <Text accessibilityElementsHidden importantForAccessibility="no" style={ladderText('sectionLabel', scheme)}>
        {title}
      </Text>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={ladderText('meta', scheme)}>{`${count} ${count === 1 ? 'metric' : 'metrics'}`}</Text>
        <ChevronIcon size={18} direction={expanded ? 'up' : 'down'} color={colors[scheme].text2} />
      </View>
    </Pressable>
  );
}
