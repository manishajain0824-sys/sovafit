import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { MealType } from '@caltracker/shared';
import { palette } from '@/theme/theme';

// The rule-18 meal icons (Breakfast sun, Lunch bowl, Dinner cutlery, Snack cookie): the meal cards and the Add-to card share them.
const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', strokeWidth: 1.8 } as const;

export function MealTypeIcon({ type, size = 26 }: { type: MealType; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.primary} {...hidden}>
      {type === 'Breakfast' ? (
        <>
          <Circle cx={12} cy={12} r={4} />
          <Path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        </>
      ) : null}
      {type === 'Lunch' ? (
        <>
          <Path d="M3 12h18a9 9 0 0 1-18 0z" />
          <Path d="M9 4c-.8 1 .8 2 0 3M14 4c-.8 1 .8 2 0 3" />
        </>
      ) : null}
      {type === 'Dinner' ? <Path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 5-3.5 8h3.5" /> : null}
      {type === 'Snack' ? (
        <>
          <Path d="M20.5 12.5A8.5 8.5 0 1 1 11.5 3.5a3 3 0 0 0 4 4 3 3 0 0 0 5 5z" />
          <Path d="M9 10h.01M14 15h.01M9 15h.01" strokeWidth={2.6} />
        </>
      ) : null}
    </Svg>
  );
}


/** The plus mark on a filled primary control. */
/** The "+" mark. Default colour is for a copper-filled button; on a surface button pass `color` (e.g. palette.ink). */
export function PlusMark({ size = 18, color = palette.onPrimary }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} strokeWidth={2.4} stroke={color} {...hidden}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}
