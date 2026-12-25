import { useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Image as CachedImage } from 'expo-image';
import type { CoachPicture } from '@/lib/coach-pictures';
import { initialSlot, onCoachError as coachFailed, onCoachLoad, onLibraryError, slotLayers, type Slot } from '@/lib/coach-photo-layers';

/** What to show for one coach picture: the signed link, and the stable key the image cache files it under. */
export type CoachSource = { uri: string; cacheKey: string };

export const coachThumbSource = (c: CoachPicture | undefined): CoachSource | undefined =>
  c ? { uri: c.thumbUrl, cacheKey: c.thumbPath } : undefined;
export const coachFullSource = (c: CoachPicture | undefined): CoachSource | undefined =>
  c && 'url' in c ? { uri: c.url, cacheKey: c.path } : undefined;

/**
 * One picture slot that fills its parent. The library picture shows first; the coach's own loads on top, out of sight,
 * and replaces it once it has LOADED, so the slot is never empty while a slow link loads. If the coach's fails, the
 * library's stays; with no library picture the placeholder shows until the coach's has loaded. Only the picture on
 * show is visible to a screen reader. Give it a `key` that changes with the exercise so its state starts over.
 * The coach's picture is cached under its storage path, so a renewed link (new token) does not load it again.
 */
export function LayeredPhoto({
  library,
  coach,
  fit,
  placeholder,
  label,
  onSize,
  onCoachError,
}: {
  library: string | undefined;
  coach: CoachSource | undefined;
  fit: 'cover' | 'contain';
  placeholder: ReactNode;
  label?: string;
  /** The natural size of the picture that just loaded (the sheet shapes its box to it). */
  onSize?: (width: number, height: number) => void;
  /** The coach's picture failed to load at this link. */
  onCoachError?: (uri: string) => void;
}) {
  const [state, setState] = useState<Slot>(initialSlot);
  const { showLibrary, showPlaceholder, mountCoach, coachVisible } = slotLayers({ ...state, coachUri: coach?.uri, libraryUri: library });
  return (
    <>
      {showLibrary ? (
        <Image
          source={{ uri: library }}
          style={styles.fill}
          resizeMode={fit}
          accessibilityLabel={label}
          onError={() => setState(onLibraryError)}
          onLoad={(e) => onSize?.(e.nativeEvent.source.width, e.nativeEvent.source.height)}
        />
      ) : null}
      {showPlaceholder ? placeholder : null}
      {coach && mountCoach ? (
        <View
          style={[styles.fill, !coachVisible && styles.hidden]}
          pointerEvents="none"
          accessibilityElementsHidden={!coachVisible}
          importantForAccessibility={coachVisible ? 'auto' : 'no-hide-descendants'}
        >
          <CachedImage
            source={{ uri: coach.uri, cacheKey: coach.cacheKey }}
            style={styles.fill}
            contentFit={fit}
            accessibilityLabel={label}
            accessibilityIgnoresInvertColors
            onLoad={(e) => {
              setState(onCoachLoad);
              onSize?.(e.source.width, e.source.height);
            }}
            onError={() => {
              setState((st) => coachFailed(st, coach.uri));
              onCoachError?.(coach.uri);
            }}
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  hidden: { opacity: 0 },
});
