import type { ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { palette } from '@/theme/theme';

// Food tab screen 1 icons (nutrition mockup v17 symbols #keys, #book, #food). Kept apart from icons.tsx so other
// Food PRs that add icons there don't clash.

const base = { viewBox: '0 0 24 24', fill: 'none', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

/** A keypad: Quick add (type calories and macros). */
export function KeysIcon({ size = 20, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} stroke={color}>
      <Rect x={4} y={3} width={16} height={18} rx={3} />
      <Path d="M8 7.5h8M8.2 12h.01M12 12h.01M15.8 12h.01M8.2 16.5h.01M12 16.5h.01M15.8 16.5h.01" />
    </Svg>
  );
}

/** An open book: Recipes. */
export function BookIcon({ size = 20, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} stroke={color}>
      <Path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13" />
    </Svg>
  );
}

/** Fork and knife: a meal with no picture (never an empty picture block). */
export function MealIcon({ size = 20, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} stroke={color}>
      <Path d="M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />
    </Svg>
  );
}

/** The search glass, drawn at the add row's size. */
export function GlassIcon({ size = 20, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} stroke={color}>
      <Path d="M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM16 16l4.5 4.5" />
    </Svg>
  );
}

/** The framed barcode (#barcode). */
export function ScanCodeIcon({ size = 20, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} stroke={color}>
      <Path d="M3 8V5.5A1.5 1.5 0 014.5 4H7M17 4h2.5A1.5 1.5 0 0121 5.5V8M21 16v2.5a1.5 1.5 0 01-1.5 1.5H17M7 20H4.5A1.5 1.5 0 013 18.5V16M7.5 8.5v7M10.5 8.5v7M13.5 8.5v7M16.5 8.5v7" />
    </Svg>
  );
}

/** A thin chevron (#back / #fwd). */
export function ThinChevron({ direction = 'right', size = 18, color = palette.text }: { direction?: 'left' | 'right'; size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} {...base} strokeWidth={2.2} stroke={color}>
      <Path d={direction === 'right' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} />
    </Svg>
  );
}
