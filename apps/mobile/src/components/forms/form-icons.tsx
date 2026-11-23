// The small line icons of the questionnaire screens (boards QN6, QN7): clock, cloud, form, lock and tick.
import type { ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { palette } from '@/theme/theme';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

type P = { size?: number; color?: ColorValue };

export function ClockIcon({ size = 14, color = palette.text }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />
      <Path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

export function CloudIcon({ size = 14, color = palette.text }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.5 4.5 0 0 0 7 18z" />
    </Svg>
  );
}

export function FormIcon({ size = 28, color = palette.text }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Rect x={5} y={3} width={14} height={18} rx={2} />
      <Path d="M9 8h6M9 12h6M9 16h4" />
    </Svg>
  );
}

export function LockIcon({ size = 12, color = palette.text2 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Rect x={5} y={11} width={14} height={10} rx={2} />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  );
}

export function TickIcon({ size = 14, color = palette.text }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}
