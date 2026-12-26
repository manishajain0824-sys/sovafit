import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { palette } from '@/theme/theme';

// Line icons drawn the way the approved mockups draw them. Bricolage's own ‹ › ↺ glyphs render tiny, so standalone
// arrows use these. Decorative: the button around each one carries the label.
const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

const CHEVRON: Record<'left' | 'right' | 'up' | 'down', string> = {
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
};

export function ChevronIcon({ size = 20, direction = 'right', color = palette.ink }: { size?: number; direction?: 'left' | 'right' | 'up' | 'down'; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d={CHEVRON[direction]} />
    </Svg>
  );
}

/** A clock with a turning arrow, for History. */
export function HistoryIcon({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <Path d="M3 3v5h5" />
      <Path d="M12 7v5l3 2" />
    </Svg>
  );
}

/** An ×, for closing and "Not now". */
export function CloseIcon({ size = 14, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" {...hidden}>
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

/** A box with an arrow leaving it: opens outside the app (Safari). */
export function OpenInNewIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Svg>
  );
}

/** A bin, for Delete set on a swiped row. */
export function TrashIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M4 7h16" />
      <Path d="M10 11v6M14 11v6" />
      <Path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <Path d="M9 7V4h6v3" />
    </Svg>
  );
}

/** Two arrows going opposite ways, for Swap today's workout (the approved swap mockup's icon). */
export function SwapIcon({ size = 16, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M7 4 3 8l4 4" />
      <Path d="M3 8h13a4 4 0 0 1 4 4" />
      <Path d="m17 20 4-4-4-4" />
      <Path d="M21 16H8a4 4 0 0 1-4-4" />
    </Svg>
  );
}

/** A sticker with a peeling corner, for the Sticker tick on the Share sheet. */
export function StickerIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M5 3h10l6 6v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <Path d="M15 3v4a2 2 0 0 0 2 2h4" />
    </Svg>
  );
}

/** Three bars, for the Summary tick on the Share sheet. */
export function SummaryIcon({ size = 18, color = palette.ink }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" {...hidden}>
      <Path d="M5 20V11M12 20V4M19 20v-6" />
    </Svg>
  );
}

/** A tick, drawn inside the Share sheet's square check box. */
export function TickIcon({ size = 14, color = palette.ink, strokeWidth = 3.2 }: { size?: number; color?: ColorValue; /** Of the icon's 24 units. */ strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}
