import Svg, { Path } from 'react-native-svg';
import { iconBadge } from '@caltracker/design-tokens';

/** Line icons for the kit (1.75 stroke, rounded). Decorative: the label next to each carries the meaning. */
export const KIT_ICONS = {
  chart: 'M4 20V11M10 20V5M16 20v-6M22 20H2',
  calendar: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 13v4M9 20h6',
  scale: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 9a4 4 0 0 1 8 0M12 9l2-2',
  chevron: 'M9 6l6 6-6 6',
} as const;
export type KitIconName = keyof typeof KIT_ICONS;

export function KitIcon({ name, color, size = iconBadge.icon }: { name: KitIconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={iconBadge.stroke} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d={KIT_ICONS[name]} />
    </Svg>
  );
}
