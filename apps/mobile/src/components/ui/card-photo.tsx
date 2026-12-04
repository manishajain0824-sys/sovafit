import { Image, StyleSheet, View } from 'react-native';
import type { WorkoutPhoto } from '@/lib/workout-photos';
import { photoFade, photoVeil, type PhotoLook } from '@/theme/theme';
import { useReduceTransparencySetting } from './button';

/**
 * A workout photo across a card's right side: the photo, a card-wide fade into the card's colour (`card`, '#RRGGBB')
 * toward the text, and a soft veil behind the title block (theme.ts, PhotoLook). `dark`: the card is dark, so pale
 * photos are toned down (WorkoutPhoto.darkOpacity).
 * Decorative: hidden from VoiceOver, never catches taps, and gone with Reduce Transparency (the plain card).
 * The card itself clips it (overflow: 'hidden') and draws the content on top.
 */
export function CardPhoto({ photo, card, look, dark, testID }: { photo: WorkoutPhoto; card: string; look: PhotoLook; dark: boolean; testID?: string }) {
  const reduceTransparency = useReduceTransparencySetting();
  if (reduceTransparency !== false) return null;
  const opacity = look.opacity * (dark ? photo.darkOpacity : 1);
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <View style={[styles.box, { width: look.width }]}>
        <Image source={photo.source} style={[styles.photo, { opacity }]} resizeMode="cover" accessibilityIgnoresInvertColors />
      </View>
      <View style={[StyleSheet.absoluteFill, { backgroundImage: photoFade(card, look) }]} />
      <View style={[styles.veil, { backgroundImage: photoVeil(card, look) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  // Sized by its box (not the file's 960 × 1200), then cropped to fill it.
  photo: { width: '100%', height: '100%' },
  // Behind the overline, title and counts (the top 150 pt, most of the width).
  veil: { position: 'absolute', top: 0, left: 0, width: '92%', height: 150 },
});
