import { Image, StyleSheet, Text, View } from 'react-native';
import { STICKERS } from '@caltracker/shared';
import { stickerImage } from '@/lib/sticker-assets';
import { lockedSilhouette, palette, stickerTheme } from '@/theme/theme';
import { Foil } from './foil';

const EMOJI = new Map(STICKERS.map((s) => [s.key, s.emoji]));
/** Stands in for art that isn't made yet (the dinosaurs and Legends, 2026-11-24): the sticker's emoji, or a paw. */
export const placeholderEmoji = (key: string): string => EMOJI.get(key) ?? '🐾';

/**
 * A sticker's art; `shiny` lays the foil shimmer over it. The reveal's pop is RevealStage (reveal-stage.tsx).
 * Decorative: the name is always read from the text beside it. The colours come from the theme tokens; the art itself is a generated image (stickerImage).
 */
export function Sticker({
  stickerKey,
  size,
  shiny = false,
  variant = 'lg',
  onDark = false,
}: {
  stickerKey: string;
  size: number;
  shiny?: boolean;
  variant?: 'lg' | 'sm' | 'locked';
  /** Drawn on the always-dark reveal screen (the foil uses the dark gold). */
  onDark?: boolean;
}) {
  const burstSize = size * stickerTheme.burstScale;
  const art = stickerImage(stickerKey, variant === 'locked' ? 'sm' : variant);
  return (
    <View style={{ width: burstSize, height: burstSize }} testID="sticker-art" accessible={false}>
      <View style={styles.art}>
        <View style={{ width: size, height: size }}>
          {art === null ? (
            // No art yet: the emoji on a round sticker-coloured disc; a locked one is faded out.
            <View
              testID="sticker-placeholder"
              style={[
                styles.placeholder,
                { width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(2, size / 28), opacity: variant === 'locked' ? 0.35 : 1 },
              ]}
            >
              <Text style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }} allowFontScaling={false}>
                {placeholderEmoji(stickerKey)}
              </Text>
            </View>
          ) : variant === 'locked' ? (
            // A locked sticker: the art's own shape, filled with one theme colour (≥ 3 : 1 on the page and cards in
            // both themes; the baked 12 % ink silhouettes vanished on Dark).
            <Image key={`${stickerKey}-locked`} source={art} style={{ width: size, height: size, tintColor: lockedSilhouette }} resizeMode="contain" />
          ) : (
            <Image key={`${stickerKey}-art`} source={art} style={{ width: size, height: size }} resizeMode="contain" />
          )}
          {shiny ? <Foil size={size} onDark={onDark} /> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  art: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  placeholder: { backgroundColor: palette.fill, borderColor: palette.card, alignItems: 'center', justifyContent: 'center' },
});
