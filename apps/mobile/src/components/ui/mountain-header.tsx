import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { DARK_REFRESH_PHOTO_OPACITY, todayHeroScrim } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import mountainDark from '../../../assets/images/today/mountain-dark.webp';
import mountainLight from '../../../assets/images/today/mountain-light.webp';

/** The cropped photo's shape (height / width) and where its highest peak sits in it (0 = top). */
const PHOTO_ASPECT = 1100 / 1024;
const PHOTO_PEAK = 0.574;

/**
 * Mountain art behind a screen's header, full bleed (rule 23: phone Home/Today only, so only Today mounts it). `height` is the
 * header area; `peakAt` is where the peak sits in it (0 = top). The art fades into the page at the bottom. Decorative: hidden from
 * VoiceOver and `pointerEvents="none"` so it never takes a touch.
 */
export function MountainHeader({ height, peakAt = 0.57, testID = 'mountain-header' }: { height: number; peakAt?: number; testID?: string }) {
  const { scheme, refresh, darkRefresh } = useTheme();
  const { width } = useWindowDimensions();
  // On a phone the photo is drawn a little wider than the screen (TD1's crop); on iPad it just covers the width.
  const photoWidth = width < 600 ? width * 1.18 : width;
  const photoHeight = photoWidth * PHOTO_ASPECT;
  const photoTop = Math.min(0, height * peakAt - photoHeight * PHOTO_PEAK);
  return (
    <View pointerEvents="none" style={[styles.backdrop, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID}>
      <Image
        source={scheme === 'dark' ? mountainDark : mountainLight}
        // Dark-theme refresh: the mountain is dimmed (restrained, like the website's assessment photo).
        style={{ position: 'absolute', right: 0, top: photoTop, width: photoWidth, height: photoHeight, ...(darkRefresh && { opacity: DARK_REFRESH_PHOTO_OPACITY }) }}
        resizeMode="cover"
      />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: todayHeroScrim(scheme, refresh, darkRefresh) }]} />
    </View>
  );
}

const styles = StyleSheet.create({ backdrop: { width: '100%', overflow: 'hidden' } });
