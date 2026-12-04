import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { photoFade, type PhotoLook } from '@/theme/theme';
import { useReduceTransparencySetting } from './button';

/**
 * A workout photo behind a card's right side, fading into the card's colour (`card`, '#RRGGBB') toward the text.
 * Decorative: hidden from VoiceOver, never catches taps, and gone with Reduce Transparency (the plain card).
 * The card itself clips it (overflow: 'hidden') and draws the content on top.
 */
export function CardPhoto({ source, card, look, testID }: { source: ImageSourcePropType; card: string; look: PhotoLook; testID?: string }) {
  const reduceTransparency = useReduceTransparencySetting();
  if (reduceTransparency !== false) return null;
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.box, { width: look.width }]}
    >
      <Image source={source} style={[styles.photo, { opacity: look.opacity }]} resizeMode="cover" accessibilityIgnoresInvertColors />
      <View style={[StyleSheet.absoluteFill, { backgroundImage: photoFade(card, look) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  // Sized by its box (not the file's 900 × 1200), then cropped to fill it.
  photo: { width: '100%', height: '100%' },
});
