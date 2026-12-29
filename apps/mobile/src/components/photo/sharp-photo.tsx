import { useEffect, useState } from 'react';
import { Image, PixelRatio, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image as CachedImage } from 'expo-image';
import { photoSourceFor, type PhotoSize } from '@caltracker/shared';
import { photoCacheReady } from '@/lib/photo-cache-guard';
import { photoImageSource } from '@/lib/photo-cache-owner';
import { palette } from '@/theme/theme';

/** False until the image cache is safe for the signed-in user (always true when the photo is not cached by key). */
function usePhotoCacheReady(cached: boolean): boolean {
  const [ready, setReady] = useState(!cached);
  useEffect(() => {
    if (!cached) return;
    let live = true;
    void photoCacheReady().then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [cached]);
  return ready;
}

/**
 * A private photo shown whole (never cropped, unless `fit` says so) at exactly `size` points. When the screen needs more pixels than the
 * 320 px thumbnail has, the full photo (1600 px long edge) is drawn, with the thumbnail blurred underneath until it
 * has loaded; stretching the thumbnail is what made photos blurry. Small previews keep using the thumbnail.
 * The box is the photo's shape, so `contain` draws it at the box size, never shrunk then stretched.
 * With `fullKey` / `thumbKey` (the photos' storage paths) expo-image draws it and files it in the cache under that
 * path, so a renewed signed link does not download it again; it first waits for the clear of another account's
 * files to be tried. After a failed or timed-out clear they may still be on disk, but they can't be shown (a photo's path
 * is only requested by someone who may see it) and the clear is tried again at the next launch. Without keys (chat photos) React Native's own Image is used, as before.
 */
export function SharpPhoto({
  full,
  thumb,
  fullKey,
  thumbKey,
  size,
  radius = 0,
  testID,
  style,
  fit = 'contain',
}: {
  full: string | undefined;
  thumb: string | undefined;
  /** Storage path of the full photo / the thumbnail: the stable cache key (never the signed link). */
  fullKey?: string | undefined;
  thumbKey?: string | undefined;
  size: PhotoSize;
  radius?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** `cover` fills a box of another shape (chat bubbles), cropping the edges. */
  fit?: 'contain' | 'cover';
}) {
  const wantsFull = photoSourceFor(size, PixelRatio.get()) === 'full';
  // Until the full photo's link is there (or for a photo still on the phone), the thumbnail stands in.
  const main = wantsFull ? (full ?? thumb) : (thumb ?? full);
  const placeholder = wantsFull && full ? thumb : undefined;
  const [loaded, setLoaded] = useState<string | null>(null);
  const cached = fullKey !== undefined || thumbKey !== undefined;
  const ready = usePhotoCacheReady(cached);
  const keyOf = (uri: string | undefined) => (uri === full ? fullKey : uri === thumb ? thumbKey : undefined);
  const showPlaceholder = placeholder !== undefined && loaded !== main;
  return (
    <View
      style={[styles.frame, { width: size.width, height: size.height, borderRadius: radius }, style]}
      testID={testID}
    >
      {showPlaceholder && ready && cached ? (
        <CachedImage
          source={photoImageSource(placeholder, keyOf(placeholder))}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          blurRadius={6}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {showPlaceholder && !cached ? (
        <Image source={{ uri: placeholder }} style={StyleSheet.absoluteFill} resizeMode={fit} blurRadius={6} accessibilityIgnoresInvertColors />
      ) : null}
      {main && cached && ready ? (
        <CachedImage
          source={photoImageSource(main, keyOf(main))}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          onLoad={() => setLoaded(main)}
          accessibilityIgnoresInvertColors
          testID={testID ? `${testID}-${main === full ? 'full' : 'thumb'}` : undefined}
        />
      ) : null}
      {main && !cached ? (
        <Image
          source={{ uri: main }}
          style={StyleSheet.absoluteFill}
          resizeMode={fit}
          onLoad={() => setLoaded(main)}
          accessibilityIgnoresInvertColors
          testID={testID ? `${testID}-${main === full ? 'full' : 'thumb'}` : undefined}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: palette.bg },
});
