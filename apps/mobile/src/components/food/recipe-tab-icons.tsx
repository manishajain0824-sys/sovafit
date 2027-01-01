// The icons on the Recipes tabs (approved picture, filters and tabs): clipboard with tick, chef's hat, star.
import type { ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import type { RecipeTab } from '@/lib/recipes-logic';

export function RecipeTabIcon({ tab, color, size = 18 }: { tab: RecipeTab; color: ColorValue; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      {tab === 'coach' ? (
        <>
          <Rect x={5} y={4.5} width={14} height={16} rx={2.5} />
          <Path d="M9 4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6H9zM9 13.2l2.2 2.2 4-4.2" />
        </>
      ) : tab === 'mine' ? (
        <Path d="M7 14.5A4 4 0 0 1 8 6.6a4.5 4.5 0 0 1 8 0 4 4 0 0 1 1 7.9V19a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1zM7 16.8h10" />
      ) : (
        <Path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />
      )}
    </Svg>
  );
}
