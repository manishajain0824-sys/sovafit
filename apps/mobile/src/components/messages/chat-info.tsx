// Chat info and Group info (drawing 2026-12-30, 1-info): the hero card with Search, the Media card, a link row, and
// the plain screen header the info, Search and Media screens share.
import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { mediaCountLabel } from '@caltracker/shared';
import { PhotoIcon } from '@/components/community/icons';
import { SearchIcon } from '@/components/food/icons';
import { font } from '@/components/food/food-type';
import { Card } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { isLargeText } from '@/lib/chat-format';
import { palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** Back, then the screen's title (and a second line, e.g. the date of an opened photo). */
export function InfoHeader({ title, sub, backTestID, fallback, children }: { title?: string; sub?: string; backTestID: string; fallback: string; children?: ReactNode }) {
  const { text } = useTheme();
  return (
    <View style={styles.header}>
      <BackButton testID={backTestID} accessibilityLabel="Back" fallback={fallback} />
      {children ?? (
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={text('sectionHeading')} maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={1}>
            {title}
          </Text>
          {sub ? <Text style={text('caption')} numberOfLines={1}>{sub}</Text> : null}
        </View>
      )}
    </View>
  );
}

/**
 * The kit accent ring round a picture (drawing: the hero circle in both themes; small circles thin, in Dark only).
 * `radius` follows the picture's own corners (a group's rounded square); a circle when left out.
 */
export function AccentRing({ children, width, darkOnly = false, radius, top = false }: { children: ReactNode; width: number; darkOnly?: boolean; radius?: number; top?: boolean }) {
  const { colors, scheme } = useTheme();
  if (darkOnly && scheme !== 'dark') return <>{children}</>;
  return <View style={[styles.ring, { borderWidth: width, borderColor: colors.selectedEdge }, radius !== undefined && { borderRadius: radius + width }, top && styles.top]}>{children}</View>;
}

/** The drawing's accent button: selected tint, accent outline, ink words ("Search", "Show in chat"). */
export function AccentButton({ label, icon, onPress, accessibilityHint, testID, wide = false }: { label: string; icon?: ReactNode; onPress: () => void; accessibilityHint?: string; testID: string; wide?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.accentButton, wide && styles.wide, { backgroundColor: colors.selectedTint, borderColor: colors.selectedEdge }, pressed && styles.pressed]}
    >
      {icon}
      <Text style={[font(800, 16), { color: colors.text }]} maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The chat's picture, name and line under it, the short accent line, and Search. */
export function InfoHero({ avatar, title, sub, onSearch, titleTestID }: { avatar: ReactNode; title: string; sub: string; onSearch: () => void; titleTestID?: string }) {
  const { text } = useTheme();
  return (
    <Card variant="hero" style={styles.hero} testID="info-hero">
      <AccentRing width={2}>{avatar}</AccentRing>
      <Text style={[text('screenTitle'), styles.heroTitle]} maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={2} testID={titleTestID}>
        {title}
      </Text>
      <Text style={[text('caption'), styles.center]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{sub}</Text>
      <View style={styles.accent} />
      <AccentButton label="Search" icon={<SearchIcon size={16} />} onPress={onSearch} accessibilityHint="Find a message in this chat" testID="info-search" />
    </Card>
  );
}

/** "Media 24 ›" and the newest photos (or "No photos yet"); the whole card opens Media. */
export function MediaCard({ count, more, thumbs, ready, onOpen }: { count: number; more: boolean; thumbs: readonly { key: string; url: string | undefined }[]; ready: boolean; onOpen: () => void }) {
  const { colors } = useTheme();
  const large = isLargeText(useWindowDimensions().fontScale);
  const slots = large ? 3 : 4;
  const shown = thumbs.slice(0, slots);
  const label = mediaCountLabel(count, more);
  return (
    <Card variant="l1" style={styles.mediaCard}>
      <Pressable
        testID="info-media"
        accessibilityRole="button"
        accessibilityLabel={label ? `Media, ${label} photos` : 'Media'}
        accessibilityHint="Opens the photos sent in this chat"
        onPress={onOpen}
        style={({ pressed }) => [styles.mediaInner, pressed && styles.pressed]}
      >
        <View style={styles.mediaTop}>
          <Text style={[font(800, 16), { color: colors.text }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>Media</Text>
          <Text style={[font(800, 16), { color: colors.copperText }]} maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="info-media-count">{`${label} ›`.trim()}</Text>
        </View>
        {ready && thumbs.length === 0 ? (
          <View style={[styles.noPhotos, { borderTopColor: colors.divider }]}>
            <Text style={[font(500, 14), { color: colors.text2 }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>No photos yet</Text>
          </View>
        ) : (
          <View style={styles.thumbs}>
            {Array.from({ length: slots }, (_, i) => shown[i]).map((t, i) =>
              t ? (
                <View key={t.key} style={[styles.thumb, { backgroundColor: colors.fill }]}>
                  {t.url ? <Image source={{ uri: t.url }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
                </View>
              ) : (
                // Fewer photos than places: the rest stay empty, so each photo keeps its size.
                <View key={`empty-${i}`} style={styles.thumb} />
              ),
            )}
          </View>
        )}
      </Pressable>
    </Card>
  );
}

/** One row that opens another screen ("Coach profile ›"). */
export function InfoLinkRow({ label, hint, onPress, testID }: { label: string; hint: string; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <Card variant="l1" style={styles.mediaCard}>
      <Pressable testID={testID} accessibilityRole="button" accessibilityHint={hint} onPress={onPress} style={({ pressed }) => [styles.linkRow, pressed && styles.pressed]}>
        <Text style={[font(800, 16), styles.flex, { color: colors.text }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{label}</Text>
        <Text style={[font(800, 16), { color: colors.copperText }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>›</Text>
      </Pressable>
    </Card>
  );
}

/** A centred card for an empty or waiting screen: a round icon, a line in bold and one under it. */
export function EmptyCard({ icon, title, line, testID }: { icon: 'search' | 'photo'; title: string; line: string; testID?: string }) {
  const { colors } = useTheme();
  const mark = colors.selectedEdge;
  return (
    <Card variant="l1" style={styles.empty} testID={testID}>
      <View style={[styles.emptyIcon, { borderColor: mark }]}>{icon === 'search' ? <SearchIcon size={22} color={mark} /> : <PhotoIcon size={22} color={mark} />}</View>
      <Text style={[font(800, 16), styles.center, { color: colors.text }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{title}</Text>
      <Text style={[font(500, 14), styles.center, { color: colors.text2 }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{line}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingVertical: space[2] },
  headerText: { flex: 1 },
  hero: { alignItems: 'center', gap: space[2], paddingVertical: space[6] },
  center: { textAlign: 'center' },
  // The drawing's name is a size under the screen title: the card holds the chat's name, not the screen's.
  heroTitle: { textAlign: 'center', fontSize: 24, lineHeight: 30 },
  accent: { width: 32, height: 3, borderRadius: 2, backgroundColor: palette.brand, marginVertical: space[2.5] },
  mediaCard: { padding: 0, overflow: 'hidden' },
  mediaInner: { padding: space[4], gap: space[3] },
  mediaTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
  noPhotos: { borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: -space[4], paddingHorizontal: space[4], paddingTop: space[4] },
  thumbs: { flexDirection: 'row', gap: space[2] },
  thumb: { flex: 1, aspectRatio: 1, borderRadius: 10, overflow: 'hidden' },
  linkRow: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: space[4] },
  flex: { flex: 1 },
  pressed: { opacity: pressedOpacity },
  empty: { alignItems: 'center', gap: space[2], paddingVertical: space[6], paddingHorizontal: space[4] },
  ring: { borderRadius: 999, overflow: 'hidden' },
  // In a row that stretches its children (search results), the ring keeps the circle's own height.
  top: { alignSelf: 'flex-start' },
  accentButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], minHeight: 44, paddingHorizontal: space[4.5], borderRadius: 999, borderWidth: 1.5 },
  wide: { alignSelf: 'stretch' },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginBottom: space[1] },
});
