import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { palette, radius } from '@/theme/theme';

/** Above this text size the picture cards go one per row, so names and the kcal line never get cut off. */
export const ONE_COLUMN_FONT_SCALE = 1.3;

export function useOneColumn(): boolean {
  return useWindowDimensions().fontScale > ONE_COLUMN_FONT_SCALE;
}

/**
 * A recipe picture across the top of a card. No photo means no picture area at all (never an empty block): the caller
 * keeps the plain text layout.
 */
export function PlanPhoto({ url, height = 96, width, testID }: { url: string | null | undefined; height?: number; width?: number; testID?: string }) {
  if (!url) return null;
  return <Image source={{ uri: url }} style={[styles.photo, { height }, width !== undefined && { width }]} accessibilityIgnoresInvertColors accessible={false} testID={testID} />;
}

const styles = StyleSheet.create({
  photo: { width: '100%', borderRadius: radius.card, backgroundColor: palette.line },
});
