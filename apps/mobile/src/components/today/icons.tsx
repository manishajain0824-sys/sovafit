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

/** Rest day: a crescent moon. */
export function MoonIcon({ color, size = 22 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M19.5 14.2A7.8 7.8 0 1 1 9.8 4.5a6.2 6.2 0 0 0 9.7 9.7z" />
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

export function ClockIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

export function DumbbellIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M3 12h18M6 8v8M9 9.5v5M18 8v8M15 9.5v5" />
    </Svg>
  );
}

export function FlameIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M12 21c-3.6 0-6-2.4-6-5.6 0-3.4 2.6-5.2 3.6-8.4 2.3 1.4 2.9 3.6 2.6 5.3 1-.6 1.7-1.8 1.8-3 1.6 1.4 4 3.6 4 6.4 0 3-2.4 5.3-6 5.3z" />
    </Svg>
  );
}

export function PlusIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** A paw print: the zoo of animal stickers. */
export function PawIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Circle cx={6.5} cy={10} r={1.8} />
      <Circle cx={10} cy={6} r={1.8} />
      <Circle cx={14} cy={6} r={1.8} />
      <Circle cx={17.5} cy={10} r={1.8} />
      <Path d="M12 11c-2.6 0-5 3.2-5 5.6 0 1.6 1.2 2.4 2.6 2.4.9 0 1.6-.5 2.4-.5s1.5.5 2.4.5c1.4 0 2.6-.8 2.6-2.4 0-2.4-2.4-5.6-5-5.6z" />
    </Svg>
  );
}

/** A rising line with an arrow (the You tab's Strength tile). */
export function TrendIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
    </Svg>
  );
}

/** Three rising bars (the You tab's Metrics tile). */
export function BarsIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M6 20v-5M12 20V10M18 20V4" />
    </Svg>
  );
}

/** An apple (the You tab's Food tile). */
export function AppleIcon({ color, size = 18 }: P) {
  return (
    <Svg {...frame(color, size)}>
      <Path d="M12 7c-1.5-1.6-5-2-6.5.5S5 15 7 18s3.5 2.5 5 1.6c1.5.9 3 1.4 5-1.6s3-8 1.5-10.5S13.5 5.4 12 7z" />
      <Path d="M12 7c0-2 1-3.5 2.5-4" />
    </Svg>
  );
}
