import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { exerciseImageUrl } from '@/lib/exercise-detail-api';
import { exerciseThumbSize, palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** A neutral dumbbell for exercises with no photo (custom exercises). */
export function PlaceholderIcon() {
  return (
    <View style={styles.dumbbell} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.plate, styles.plateSmall]} />
      <View style={styles.plate} />
      <View style={styles.bar} />
      <View style={styles.plate} />
      <View style={[styles.plate, styles.plateSmall]} />
    </View>
  );
}

/**
 * The exercise's first photo as a small rounded square (or a placeholder). Tap opens its info sheet. Without
 * onPress it is only a picture inside something tappable (a pick-one card): no tap and no screen-reader stop.
 */
export function ExerciseThumb({
  name,
  detail,
  testID,
  onPress,
  size,
  rounded,
}: {
  name: string;
  detail: ExerciseDetail | undefined;
  testID: string;
  onPress?: () => void;
  /** A larger square than the usual 40 pt (logger v2's current-exercise card), with its corner radius. */
  size?: number;
  rounded?: number;
}) {
  const { radius } = useTheme();
  // The coach's own small picture if there is one, else the library's. A photo that can't load (offline, removed,
  // link expired) falls back to the next, then to the placeholder instead of an empty square.
  const coach = detail?.coachPictures?.[0]?.thumbUrl;
  const library = detail?.imagePaths[0] ? exerciseImageUrl(detail.imagePaths[0]) : undefined;
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = [coach, library].find((u): u is string => !!u && !failed.includes(u));
  const photo =
    shown ? (
      <Image
        key={shown}
        source={{ uri: shown }}
        style={styles.image}
        resizeMode="cover"
        onError={() => setFailed((f) => [...f, shown])}
      />
    ) : (
      <PlaceholderIcon />
    );
  if (!onPress) {
    return (
      <View
        testID={testID}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.thumb, { borderRadius: radius.input }, size !== undefined && { width: size, height: size }, rounded !== undefined && { borderRadius: rounded }]}
      >
        {photo}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name} photo`}
      // Screen readers skip the photo: something beside it offers the same sheet, so they stop once. On the
      // logging screens the name opens it; on the workout preview the exercise row has an "Exercise info" action.
      accessibilityElementsHidden
      importantForAccessibility="no"
      hitSlop={space[1]}
      style={({ pressed }) => [styles.thumb, { borderRadius: radius.input }, size !== undefined && { width: size, height: size }, rounded !== undefined && { borderRadius: rounded }, pressed && { opacity: pressedOpacity }]}
    >
      {photo}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  thumb: {
    width: exerciseThumbSize,
    height: exerciseThumbSize,
    overflow: 'hidden',
    backgroundColor: palette.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: '100%', height: '100%' },
  dumbbell: { flexDirection: 'row', alignItems: 'center' },
  bar: { width: space[2], height: 2, backgroundColor: palette.text2 },
  plate: { width: space[1], height: space[4], borderRadius: 1, backgroundColor: palette.text2 },
  plateSmall: { height: space[2.5] },
});
