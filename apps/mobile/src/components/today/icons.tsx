import Svg, { Circle, Path, Rect } from 'react-native-svg';

// Thin outline icons for Today's rows (the TH boards' icon set). Colour comes from the caller (useTheme().colors), so
// they redraw when the theme changes. Decorative: the row's label says what it is.
type P = { color: string; size?: number };
const frame = (color: string, size: number) =>
  ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', accessibilityElementsHidden: true, importantForAccessibility: 'no' }) as const;

export function TrophyIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 3.7 4.7M16 6h3.5c0 3-1.5 4.5-3.7 4.7M12 13v4M8.5 20h7M10 17h4" />
    </Svg>
  );
}

export function CalendarIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Rect x={3.5} y={5} width={17} height={15} rx={3} />
      <Path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}

export function PeopleIcon({ color, size = 20 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Circle cx={12} cy={8} r={3} />
      <Circle cx={5} cy={10} r={2.2} />
      <Circle cx={19} cy={10} r={2.2} />
      <Path d="M7 19c0-2.8 2.2-5 5-5s5 2.2 5 5M2 18c0-2 1.3-3.5 3-3.8M22 18c0-2-1.3-3.5-3-3.8" />
    </Svg>
  );
}

export function ChevronRight({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M9 5l7 7-7 7" />
    </Svg>
  );
}

export function BellIcon({ color, size = 20 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <Path d="M10 20.5a2 2 0 0 0 4 0" />
    </Svg>
  );
}
