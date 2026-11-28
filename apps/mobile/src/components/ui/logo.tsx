import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import {
  LOGO_LOCKUP,
  LOGO_MARK_PATH,
  LOGO_MARK_VIEWBOX,
  LOGO_WORD_PARTS,
  LOGO_WORD_STROKE,
} from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';

/** Height of the lockup (as the old mark beside a 19 / 34 pt wordmark). */
const HEIGHT = { md: 28, lg: 49 } as const;

type Tone = 'brand' | 'mono';

/** The Sovafit mark ("Step Up": a forward-leaning peak with one stair cut into its rising edge), drawn from the theme's
 *  tokens: logo copper in light, ivory in dark; `mono` uses the text colour (single-colour logo). */
export function LogoMark({ size, tone = 'brand' }: { size: number; tone?: Tone }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox={LOGO_MARK_VIEWBOX} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={LOGO_MARK_PATH} fill={tone === 'mono' ? colors.text : colors.logoMark} />
    </Svg>
  );
}

/** The full logo: the mark and the drawn "sovafit" wordmark, read as one image named Sovafit. `color` draws the whole
 *  logo in that one colour (e.g. ink on the copper share card, where a copper mark would vanish). */
export function Logo({ size = 'md', tone = 'brand', color }: { size?: keyof typeof HEIGHT; tone?: Tone; color?: string }) {
  const { colors } = useTheme();
  const height = HEIGHT[size];
  const width = Math.round((height * LOGO_LOCKUP.width) / LOGO_LOCKUP.height);
  const ink = color ?? colors.text;
  const markColor = color ?? (tone === 'mono' ? colors.text : colors.logoMark);
  const { mark, word } = LOGO_LOCKUP;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Sovafit" style={{ alignSelf: 'flex-start' }}>
      <Svg width={width} height={height} viewBox={LOGO_LOCKUP.viewBox}>
        <Path
          d={LOGO_MARK_PATH}
          transform={`translate(${mark.x} ${mark.y}) scale(${mark.scale})`}
          fill={markColor}
        />
        <G transform={`translate(${word.x} ${word.y})`}>
          {LOGO_WORD_PARTS.map((p, i) => {
            const paint =
              p.paint === 'stroke'
                ? { fill: 'none', stroke: ink, strokeWidth: LOGO_WORD_STROKE, strokeLinecap: 'butt' as const, strokeLinejoin: 'miter' as const }
                : { fill: ink };
            return p.kind === 'path' ? <Path key={i} d={p.d} {...paint} /> : <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} {...paint} />;
          })}
        </G>
      </Svg>
    </View>
  );
}
