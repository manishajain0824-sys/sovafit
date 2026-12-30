// Media of one chat (drawing 2026-12-30, 3-media): its photos by month, three to a row; a tap opens the photo with who
// sent it, when, its caption and "Show in chat".
import { useMemo, useState } from 'react';
import { useOnReturn } from '@/lib/use-on-return';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as tokenColors } from '@caltracker/design-tokens';
import { mediaSections, photoTimeLabel, type MediaPhoto } from '@caltracker/shared';
import { font } from '@/components/food/food-type';
import { Modal } from '@/components/ui/app-modal';
import { ChevronIcon } from '@/components/ui/icons';
import type { ChatRef } from '@/lib/chat-search-api';
import { useChatMedia } from '@/lib/use-chat-media';
import { palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { AccentButton, EmptyCard, InfoHeader } from './chat-info';
import { ChatBackdrop } from './chat-look';
import { useSignedUrls } from './use-signed-urls';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const PER_ROW = 3;
const GAP = 3;

type Line = { kind: 'label'; key: string; title: string } | { kind: 'row'; key: string; photos: MediaPhoto[] };

export function ChatMediaView({ chat, nameOf, me, sign, fallback, emptyLine, thisMonth, onShowInChat }: {
  chat: ChatRef | null;
  nameOf: (senderId: string) => string;
  me: string;
  sign?: (paths: string[]) => Promise<Record<string, string>>;
  fallback: string;
  emptyLine: string;
  /** "This month" over the newest photos (the group drawing) or the month's name (the coach chat drawing). */
  thisMonth: boolean;
  onShowInChat: (messageId: string) => void;
}) {
  const { colors } = useTheme();
  const media = useChatMedia(chat);
  const [open, setOpen] = useState<MediaPhoto | null>(null);
  useOnReturn(media.reload);
  // Read again and its message is gone (deleted, hidden, photo expired): the photo closes.
  if (open && media.status === 'ready' && !media.photos.some((p) => p.key === open.key)) setOpen(null);
  const timeZone = useMemo(zone, []);
  const width = Math.min(useWindowDimensions().width, 760);
  const side = Math.floor((width - space[4] * 2 - GAP * (PER_ROW - 1)) / PER_ROW);

  const lines = useMemo(() => {
    const out: Line[] = [];
    for (const section of mediaSections(media.photos, new Date().toISOString(), timeZone, { thisMonth })) {
      out.push({ kind: 'label', key: `label-${section.title}`, title: section.title });
      for (let i = 0; i < section.items.length; i += PER_ROW) out.push({ kind: 'row', key: section.items[i]?.key ?? `${section.title}-${i}`, photos: section.items.slice(i, i + PER_ROW) });
    }
    return out;
  }, [media.photos, timeZone, thisMonth]);
  const paths = useMemo(() => {
    const out = media.photos.map((p) => p.thumbPath);
    if (open) out.push(open.path);
    return out;
  }, [media.photos, open]);
  const urls = useSignedUrls(paths, sign ? { sign } : {});
  const who = (id: string) => (id === me ? 'You' : nameOf(id));

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <ChatBackdrop />
      <View style={styles.column}>
        <InfoHeader title="Media" backTestID="media-back" fallback={fallback} />
        {media.status === 'loading' ? (
          <ActivityIndicator style={styles.loading} color={palette.ink} accessibilityLabel="Loading photos" />
        ) : media.status === 'failed' ? (
          <View style={styles.middle}><EmptyCard icon="photo" title="Couldn’t load the photos" line="Check your connection and try again." testID="media-failed" /></View>
        ) : media.photos.length === 0 ? (
          <View style={styles.middle}><EmptyCard icon="photo" title="No photos yet" line={emptyLine} testID="media-none" /></View>
        ) : (
          <FlatList
            testID="media-grid"
            data={lines}
            keyExtractor={(l) => l.key}
            contentContainerStyle={styles.list}
            onEndReached={() => void media.loadMore()}
            onEndReachedThreshold={0.6}
            renderItem={({ item: l }) =>
              l.kind === 'label' ? (
                <Text style={[font(800, 12), styles.label, { color: colors.text2 }]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>{l.title.toUpperCase()}</Text>
              ) : (
                <View style={styles.row}>
                  {l.photos.map((p) => (
                    <Pressable
                      key={p.key}
                      testID="media-photo"
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`Photo from ${who(p.senderId)}, ${photoTimeLabel(p.createdAt, timeZone)}`}
                      onPress={() => setOpen(p)}
                      style={({ pressed }) => [styles.photo, { width: side, height: side, backgroundColor: colors.fill }, pressed && styles.pressed]}
                    >
                      {urls[p.thumbPath] ? <Image source={{ uri: urls[p.thumbPath] }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
                    </Pressable>
                  ))}
                </View>
              )
            }
          />
        )}
      </View>
      <Modal visible={open !== null} animationType="fade" onRequestClose={() => setOpen(null)}>
        {open ? (
          <SafeAreaView style={styles.fill} edges={['top', 'bottom', 'left', 'right']}>
            <View style={styles.viewerTop}>
              <Pressable testID="photo-close" accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => setOpen(null)} style={styles.back}>
                <ChevronIcon direction="left" color={colors.text} />
              </Pressable>
              <View style={styles.flex}>
                <Text style={[font(800, 17), { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{who(open.senderId)}</Text>
                <Text style={[font(500, 13), { color: colors.text2 }]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{photoTimeLabel(open.createdAt, timeZone)}</Text>
              </View>
            </View>
            <View style={styles.dark} testID="photo-page">
              <View style={styles.flex}>
                {urls[open.path] ? (
                  <Image source={{ uri: urls[open.path] }} style={styles.full} resizeMode="contain" accessibilityIgnoresInvertColors accessibilityLabel="Photo" />
                ) : (
                  <ActivityIndicator style={styles.flex} color={palette.onBrand} accessibilityLabel="Loading photo" />
                )}
              </View>
              {open.caption ? <Text style={[font(700, 16), styles.caption]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{open.caption}</Text> : null}
            </View>
            <View style={styles.viewerBottom}>
              <AccentButton label="Show in chat" wide testID="photo-show-in-chat" accessibilityHint="Opens the chat at this photo" onPress={() => onShowInChat(open.messageId)} />
            </View>
          </SafeAreaView>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  loading: { marginTop: space[8] },
  // High on the screen, as drawn: the keyboard covers the lower half while typing.
  middle: { flex: 1, padding: space[4], paddingTop: 96 },
  list: { paddingHorizontal: space[4], paddingBottom: space[8] },
  label: { letterSpacing: 1, marginTop: space[4], marginBottom: space[2] },
  row: { flexDirection: 'row', gap: GAP, marginBottom: GAP },
  pressed: { opacity: pressedOpacity },
  // The drawing's small rounded corners.
  photo: { borderRadius: 6, overflow: 'hidden' },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingVertical: space[2] },
  back: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  dark: { flex: 1, backgroundColor: palette.onBrand },
  full: { width: '100%', height: '100%' },
  // The photo page stays dark in both themes, so its words use the Dark theme's text colour.
  caption: { color: tokenColors.dark.text, padding: space[4] },
  viewerBottom: { padding: space[3] },
});
