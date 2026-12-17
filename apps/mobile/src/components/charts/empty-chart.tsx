import { View } from 'react-native';
import { chartEmptyStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';

/** The empty chart (a range with no sessions): a dashed outline in the track colour, drawn for looks only (no data, no words). */
export function EmptyChart({ testID }: { testID?: string }) {
  const { scheme } = useTheme();
  return <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={chartEmptyStyle(scheme)} />;
}
