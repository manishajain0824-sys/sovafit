import { forwardRef } from 'react';
import { PixelRatio, StyleSheet, View, type HostInstance } from 'react-native';
import type { StickerCardData } from '@/lib/sticker-card-logic';
import { SAVED_CARD_PX } from '@/lib/save-image-logic';
import { StickerCard } from './sticker-card';

/**
 * The picture "Save image" puts in the photo library: the sticker card, drawn at the width that is 1,080 pixels on
 * this phone, so the capture is sharp and always 1080 × 1350 (save-image.ts). No moving foil. Rendered off screen by
 * whoever offers the button.
 */
export const ShareCard = forwardRef<HostInstance, { data: StickerCardData; onReady?: () => void }>(function ShareCard({ data, onReady }, ref) {
  return <StickerCard ref={ref} data={data} width={SAVED_CARD_PX.width / PixelRatio.get()} still testID="share-card" onReady={onReady} />;
});

/** Keeps a share card out of sight but still drawn, so it can be captured. */
export function OffScreen({ children }: { children: React.ReactNode }) {
  return (
    <View pointerEvents="none" style={styles.off} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  off: { position: 'absolute', left: -4000, top: 0 },
});
