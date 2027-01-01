import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { palette } from '@/theme/theme';

// Line icons for the food screens. Decorative: the button around each one carries the label.
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

/** Fork and knife: the glyph of a meal with no photo on the swap sheet (mockup v21 screen 3). */
export function ForkKnifeIcon({ size = 20, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={1.8} {...hidden}>
      <Path d="M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />
    </Svg>
  );
}

export function CameraIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Rect x={3} y={6} width={18} height={14} rx={3} />
      <Circle cx={12} cy={13} r={3.5} />
      <Path d="M9 6l1.5-2h3L15 6" />
    </Svg>
  );
}

export function BarcodeIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
      <Path d="M8 9v6M12 9v6M16 9v6" />
    </Svg>
  );
}

export function PencilIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2.2} {...hidden}>
      <Path d="M4 20h4l10-10-4-4L4 16z" />
      <Path d="M13 7l4 4" />
    </Svg>
  );
}

export function ChevronIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M9 6l6 6-6 6" />
    </Svg>
  );
}

export function BackIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2.4} {...hidden}>
      <Path d="M15 6l-6 6 6 6" />
    </Svg>
  );
}

export function SearchIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Circle cx={11} cy={11} r={7} />
      <Path d="M20 20l-3.5-3.5" />
    </Svg>
  );
}

export function BowlIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M4 11h16a8 8 0 0 1-16 0z" />
      <Path d="M8 7c0-1.5 1-2 1-3M12 7c0-1.5 1-2 1-3M16 7c0-1.5 1-2 1-3" />
    </Svg>
  );
}

export function CloseIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2.6} {...hidden}>
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function MoreIcon({ size = 20, dot = 2 }: { size?: number; dot?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={palette.ink} {...hidden}>
      <Circle cx={5} cy={12} r={dot} />
      <Circle cx={12} cy={12} r={dot} />
      <Circle cx={19} cy={12} r={dot} />
    </Svg>
  );
}

export function CalendarIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2} {...hidden}>
      <Rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <Path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}

/** A plain clock: the recipe's total time on its page. */
export function ClockIcon({ size = 16, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2} {...hidden}>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3 2" />
    </Svg>
  );
}

/** Head and shoulders: "From your coach" on a recipe. */
export function PersonIcon({ size = 15, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.1} {...hidden}>
      <Circle cx="12" cy="8" r="3.6" />
      <Path d="M5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5" />
    </Svg>
  );
}

export function CaretIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2.8} {...hidden}>
      <Path d="M6 9l6 6 6-6" />
    </Svg>
  );
}

/** Plate with a fork and knife: the quiet placeholder for a recipe with no photo (FD2). */
export function PlateIcon({ size = 40, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={1.6} {...hidden}>
      <Circle cx={12} cy={12} r={6} />
      <Circle cx={12} cy={12} r={3.5} />
      <Path d="M3 4v5a1.5 1.5 0 0 0 3 0V4M4.5 9v11" />
      <Path d="M20.5 20V4c-1.5 1-2.5 3-2.5 6h2.5" />
    </Svg>
  );
}

/** Favourite heart: outline when off, filled (ink) when on. */
export function HeartIcon({ size = 22, filled = false, color = palette.ink }: { size?: number; filled?: boolean; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} fill={filled ? color : 'none'} {...hidden}>
      <Path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </Svg>
  );
}

/** Recipe star: outline when off, filled (ink) when on. */
export function StarIcon({ size = 22, filled = false }: { size?: number; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.ink} strokeWidth={2} fill={filled ? palette.ink : 'none'} {...hidden}>
      <Path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" />
    </Svg>
  );
}

/** The dumbbell on the coach's recipe tag. */
export function TagDumbbellIcon({ size = 12, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M7 12h10M7 5v14M17 5v14M2.5 8.5v7M21.5 8.5v7" />
    </Svg>
  );
}

/** A chef's hat (the Recipes row). */
export function ChefHatIcon({ size = 24, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={1.7} {...hidden}>
      <Path d="M7 20h10v-5H7zM7 15C4.5 15 3 13.2 3 11.2 3 9.3 4.4 8 6.2 8c.3-2.3 2.8-4 5.8-4s5.5 1.7 5.8 4c1.8 0 3.2 1.3 3.2 3.2 0 2-1.5 3.8-4 3.8" />
    </Svg>
  );
}

/** Shopping list (screen 6): the tick in a chip or ticked box, the "+" of New list / Add an item, and Share list. */
export function TickMark({ size = 16, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.8} {...hidden}>
      <Path d="M5 12.5l4.5 4.5L19 7" />
    </Svg>
  );
}

export function AddMark({ size = 16, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** Sharing a recipe: two arrows round (the group sees the earlier version, Update). */
export function RefreshIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M20 11a8 8 0 0 0-14.3-4.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4.5L20 15M20 20v-5h-5" />
    </Svg>
  );
}

/** An "i" in a circle (removed by the coach, and a failed share). */
export function InfoIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2} {...hidden}>
      <Path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.5h.01" />
    </Svg>
  );
}

/** A list: three lines with a dot each (the Shopping list button on My meal plan). */
export function ListIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </Svg>
  );
}

/** A list with ticks: the Shopping list button (look-check v21). */
export function ListTicksIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M3.5 6l1.5 1.5L8 4.5M3.5 12l1.5 1.5L8 10.5M3.5 18l1.5 1.5L8 16.5M12 6h9M12 12h9M12 18h9" />
    </Svg>
  );
}

export function ShareIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Path d="M12 15V3M8 7l4-4 4 4M5 12v8h14v-8" />
    </Svg>
  );
}

/** The numbered-list button of the Recipe Editor's Instructions box (MJ, 24 Dec 2026). */
export function NumberedListIcon({ size = 20, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M10 6h10M10 12h10M10 18h10" />
      <Path d="M4 4.5l1.5-1V9M3.2 14.6c.3-1.2 2.6-1.2 2.6.2 0 1.1-2.6 2-2.6 3.2h2.8" strokeWidth={1.7} />
    </Svg>
  );
}

export function UndoIcon({ size = 18, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
    </Svg>
  );
}

export function RedoIcon({ size = 18, color = palette.text2 }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
    </Svg>
  );
}

/** The cart on the recipe page's "Add to shopping list" button. */
export function CartIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2} {...hidden}>
      <Path d="M3 4h2l2.2 11h10.3L20 7H6" />
      <Circle cx={9} cy={19} r={1.3} />
      <Circle cx={16} cy={19} r={1.3} />
    </Svg>
  );
}

export function PlusIcon({ size = 20, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.4} {...hidden}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}
