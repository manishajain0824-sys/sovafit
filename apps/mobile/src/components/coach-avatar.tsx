import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { cardLevels } from '@caltracker/design-tokens';
import { initials } from '@/lib/workouts';
import { elevatedFill, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * The coach's photo, or their initials when there is no photo (or it cannot load, e.g. offline). `ring` draws an ink
 * outline that wide; large avatars (80 pt and up) get initials sized to the circle.
 */
export function CoachAvatar({
  name,
  url,
  size = 52,
  ring = 0,
  self = false,
  radius,
  tint = false,
}: {
  name: string;
  url: string | null;
  size?: number;
  ring?: number;
  /** The client themself: a different tint, so their initials never look like the coach's (e.g. both "DC"). */
  self?: boolean;
  /** A rounded square (this corner radius) instead of a circle: group chats. */
  radius?: number;
  /** The chat header's ring: hero edge, and initials in the accent on the selected tint. */
  tint?: boolean;
}) {
  const { text, restyled, lift, colors, scheme } = useTheme();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = url !== null && failedUrl !== url;
  const box = { width: size, height: size, borderRadius: radius ?? size / 2 };
  // Light/dark-theme refresh: a soft hairline ring instead of the heavy ink one.
  const outline = ring > 0 ? { borderWidth: ring, borderColor: restyled ? palette.divider : palette.line } : null;
  const inner = { width: size - 2 * ring, height: size - 2 * ring, borderRadius: radius === undefined ? (size - 2 * ring) / 2 : Math.max(0, radius - ring) };

  return (
    <View
      style={[styles.box, self && styles.self, box, restyled && !showPhoto && [styles.white, ring > 0 ? null : lift('outline')], outline, tint && { borderWidth: 1.5, borderColor: cardLevels[scheme].heroBorder }, tint && !showPhoto && { backgroundColor: colors.selectedTint }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="coach-avatar"
    >
      {showPhoto ? (
        <Image source={{ uri: url }} style={inner} onError={() => setFailedUrl(url)} accessible={false} />
      ) : (
        // Initials stop growing at large text sizes: the circle doesn't grow with them.
        <Text maxFontSizeMultiplier={1} style={[size >= 80 ? [text('screenTitle'), { fontSize: Math.round(size * 0.35) }] : text('sectionHeading'), { fontSize: Math.min(size >= 80 ? Math.round(size * 0.35) : 16, Math.round(size * 0.4)) }, tint && styles.tintInitials]}>
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill, overflow: 'hidden' },
  self: { backgroundColor: palette.fill },
  // Light/dark-theme refresh: initials in a white circle with a hairline (the sand fill vanished on the page and cards).
  white: { backgroundColor: elevatedFill },
  tintInitials: { fontSize: 13, color: palette.accentText },
});
