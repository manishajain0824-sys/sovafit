import { useId, useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import {
  LOGO_LOCKUP,
  LOGO_SMALL_BELOW,
  LOGO_TINY_MARK,
  logoLockupSvg,
  logoTinyMarkSvg,
  logoUid,
} from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';

/** Height of the lockup: md (headers) draws the tiny owl, lg (sign-in, welcome) the full owl with its O-V-A face. */
const HEIGHT = { md: 36, lg: 64 } as const;

type Tone = 'brand' | 'mono';

/** The Sova owl alone (the tiny cut, for small sizes), in the theme's logo copper; `mono` uses the text colour. */
export function LogoMark({ size, tone = 'brand' }: { size: number; tone?: Tone }) {
  const { colors } = useTheme();
  const fill = tone === 'mono' ? colors.text : colors.logoMark;
  const xml = useMemo(
    () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_TINY_MARK.viewBox}">${logoTinyMarkSvg(fill)}</svg>`,
    [fill],
  );
  return <SvgXml xml={xml} width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

/** The full logo: the owl and the drawn "sovafit" wordmark, read as one image named Sovafit. `color` draws the whole
 *  logo in that one colour (e.g. ink on the copper share card, where a copper owl would vanish). */
export function Logo({ size = 'md', tone = 'brand', color }: { size?: keyof typeof HEIGHT; tone?: Tone; color?: string }) {
  const { colors } = useTheme();
  const uid = logoUid(useId());
  const height = HEIGHT[size];
  const cut = height < LOGO_SMALL_BELOW ? 'small' : 'full';
  const lockup = LOGO_LOCKUP[cut];
  const width = Math.round((height * lockup.width) / lockup.height);
  const word = color ?? colors.text;
  const mark = color ?? (tone === 'mono' ? colors.text : colors.logoMark);
  const xml = useMemo(
    () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${lockup.viewBox}">${logoLockupSvg({ cut, mark, word, uid })}</svg>`,
    [lockup.viewBox, cut, mark, word, uid],
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Sovafit" style={{ alignSelf: 'flex-start' }}>
      <SvgXml xml={xml} width={width} height={height} />
    </View>
  );
}
