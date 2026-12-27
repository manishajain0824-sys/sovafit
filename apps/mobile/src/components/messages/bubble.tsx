import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { deletedLine, editedLabel, messageYoutubeIds, photoDisplaySize, thumbPathOf, type DeletedBy, type Message, type OutboxItem, type ReactionPillFace } from '@caltracker/shared';
import { SharpPhoto, useNaturalSize } from '@/components/photo/sharp-photo';
import { bubbleFill, bubbleStyle, litBubbleStyle, reactionPillStyle } from '@/components/ui/painter-coach';
import { clockTime } from '@/lib/chat-format';
import { fontFamilyFor } from '@/theme/fonts';
import { withPressed } from '@/theme/pressed';
import { palette, pressedOpacity, radius, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export type BubbleProps = {
  item: (Message & { removed?: boolean; expired?: boolean; editedAt?: string | null; deleted?: DeletedBy | null }) | OutboxItem;
  /** The reactions under the message (both chats). */
  pill?: ReactionPillFace | null | undefined;
  /** Opens who reacted; without it the pill is only shown. */
  onOpenReactions?: (() => void) | undefined;
  /** Who sent it (others' messages in a group chat). */
  sender?: string | undefined;
  /** Whose message the ··· button says it is, when there is no `sender` line (the coach in the private chat). */
  from?: string | undefined;
  /** Opens the press and hold menu (also the ··· by the time). Not given: nothing to offer for this message. */
  onLongPress?: (() => void) | undefined;
  /** Lifted out of the chat by press and hold: the bubble alone, no taller than this (it fades out below it). */
  heldMaxHeight?: number | undefined;
  /** Being edited: outlined (picture edit-1). */
  lit?: boolean | undefined;
  mine: boolean;
  seen: boolean;
  timeZone: string;
  /** Signed links by storage path. */
  urls: Record<string, string>;
  /** Why a failed message failed, if known. */
  error?: string | undefined;
  onRetry: (clientMsgId: string) => void;
  onDelete: (clientMsgId: string) => void;
  onOpenPhoto: (uri: string) => void;
};

/** A chat photo whole (uncropped) at its own shape, up to 240 x 320 points; a square until its size is known. */
function BubblePhoto({ pathKey, full, thumb }: { pathKey: string; full: string | undefined; thumb: string | undefined }) {
  const natural = useNaturalSize(pathKey, thumb ?? full);
  return <SharpPhoto full={full} thumb={thumb} size={photoDisplaySize(natural, PHOTO_BOX)} radius={radius.input} testID="message-photo" />;
}

const PHOTO_BOX = { maxWidth: 240, maxHeight: 320 };

/** The reactions pill: the emojis and, from two people up, their number. Sits over the bubble's bottom edge. */
function ReactionPill({ face, mine, onOpen }: { face: ReactionPillFace; mine: boolean; onOpen: (() => void) | undefined }) {
  const { text, scheme } = useTheme();
  const look = reactionPillStyle(face.mine, scheme);
  const inside = (
    <>
      <Text style={styles.pillEmoji} maxFontSizeMultiplier={PILL_MAX_SCALE}>{face.emojis.join('')}</Text>
      {face.countLabel ? <Text style={[text('caption'), styles.pillCount, look.count]} maxFontSizeMultiplier={PILL_MAX_SCALE}>{face.countLabel}</Text> : null}
    </>
  );
  const style = [styles.pill, mine ? styles.pillMine : styles.pillTheirs, look.face];
  if (!onOpen) return <View accessible accessibilityRole="text" accessibilityLabel={face.label} testID="message-reactions" style={style}>{inside}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${face.label}. Show who reacted`} testID="message-reactions" onPress={onOpen} hitSlop={8} style={({ pressed }) => [style, pressed && { opacity: pressedOpacity }]}>
      {inside}
    </Pressable>
  );
}

/** The lower edge of a held message too tall for the screen: it fades into the bubble's own colour (picture hold-1). */
function Fade({ color }: { color: string }) {
  return (
    <Svg style={styles.fade} pointerEvents="none" preserveAspectRatio="none" viewBox="0 0 1 1">
      <Defs>
        <LinearGradient id="held-fade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0} />
          <Stop offset="1" stopColor={color} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={1} height={1} fill="url(#held-fade)" />
    </Svg>
  );
}

/** The largest text draws the pill at about 1.5 times (picture big-1), so it still fits under a short bubble. */
const PILL_MAX_SCALE = 1.5;

/**
 * One message: photos, text, YouTube cards, then "Seen" (my messages, not a deleted line), the time (or Sending… / Not sent · Tap to retry) and "Edited".
 * A deleted message is one grey line; reactions are a pill over the bubble's bottom edge, on the sender's side.
 */
export function Bubble({ item, sender, from, onLongPress: hold, mine, seen, timeZone, urls, error, onRetry, onDelete, onOpenPhoto, pill, onOpenReactions, heldMaxHeight, lit }: BubbleProps) {
  const { text, scheme } = useTheme();
  // How tall the held message would be unclipped, to know whether it fades out.
  const [fullHeight, setFullHeight] = useState(0);
  const pending = 'state' in item ? item : null;
  // A message still on its way shows its local files; a sent one shows the full photo (thumbnail as placeholder).
  const photos = item.imagePaths.map((p) => ({
    key: p,
    thumb: pending ? p : urls[thumbPathOf(p)],
    full: pending ? undefined : urls[p],
  }));
  const removed = 'removed' in item && item.removed === true;
  const expired = 'expired' in item && item.expired === true;
  // A deleted line keeps nothing of the message, shows no reactions, and has nothing to hold.
  const goneLine = removed ? deletedLine(('deleted' in item && item.deleted) || 'coach', mine) : null;
  // A deleted line never says "Seen" (as on the website): only the grey line and the time.
  const showSeen = seen && !goneLine;
  const onLongPress = removed ? undefined : hold;
  const edited = !removed && !pending && 'editedAt' in item ? editedLabel(item.editedAt) : null;
  const face = !removed && !pending ? (pill ?? null) : null;
  const shownPhotos = removed ? [] : photos;
  const youtube = removed ? [] : messageYoutubeIds(item.body);
  const failed = pending?.state === 'failed';
  const reactions = face ? <ReactionPill face={face} mine={mine} onOpen={onOpenReactions} /> : null;
  const options =
    onLongPress && !removed ? (
      // The visible (and VoiceOver) way to what a long press on the bubble does.
      <Pressable accessibilityRole="button" accessibilityLabel={mine ? 'Message options, your message' : `Message options, from ${sender ?? from ?? 'a member'}`} testID="message-options" onPress={onLongPress} hitSlop={14} style={withPressed(null)}>
        <Text style={text('caption')}>···</Text>
      </Pressable>
    ) : null;
  if (heldMaxHeight !== undefined) {
    const fill = bubbleFill(mine, scheme);
    return (
      <View style={[styles.heldBubble, bubbleStyle(mine, scheme), { backgroundColor: fill, maxHeight: heldMaxHeight }]} testID="message-held">
        <View style={styles.heldInside} onLayout={(e) => setFullHeight(e.nativeEvent.layout.height)}>
          {shownPhotos.length > 0 ? (
            <View style={styles.photos}>
              {shownPhotos.map((p, i) => <BubblePhoto key={i} pathKey={p.key} full={p.full} thumb={p.thumb} />)}
            </View>
          ) : null}
          {item.body ? <Text style={[text('body'), mine && styles.mineText]}>{item.body}</Text> : null}
        </View>
        {fullHeight > heldMaxHeight ? <Fade color={fill} /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]} testID={pending ? 'message-pending' : 'message'}>
      {sender ? <Text style={text('caption')}>{sender}</Text> : null}
      <Pressable
        accessible={false}
        onLongPress={onLongPress}
        style={[styles.bubble, bubbleStyle(mine, scheme), mine && styles.bubbleMine, failed && styles.bubbleFailed, lit && litBubbleStyle(scheme), face && styles.bubbleWithPill]}
      >
        {goneLine ? <Text style={[text('body'), styles.gone]}>{goneLine}</Text> : null}
        {shownPhotos.length > 0 ? (
          <View style={styles.photos}>
            {shownPhotos.map((p, i) => (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`Open photo ${i + 1}`}
                disabled={!p.full}
                onPress={() => p.full && onOpenPhoto(p.full)}
                onLongPress={onLongPress}
                style={({ pressed }) => [pressed && { opacity: pressedOpacity }]}
              >
                <BubblePhoto pathKey={p.key} full={p.full} thumb={p.thumb} />
              </Pressable>
            ))}
          </View>
        ) : null}
        {item.body && !removed ? <Text style={[text('body'), mine && styles.mineText]} selectable={!onLongPress}>{item.body}</Text> : null}
        {expired && !removed ? <Text style={[text('body'), styles.gone]}>Photo no longer kept</Text> : null}
        {youtube.map((id) => (
          <Pressable
            key={id}
            accessibilityRole="link"
            accessibilityLabel="Watch on YouTube"
            onPress={() => void Linking.openURL(`https://www.youtube.com/watch?v=${id}`)}
            style={({ pressed }) => [styles.youtube, pressed && { opacity: pressedOpacity }]}
          >
            <Image source={{ uri: `https://img.youtube.com/vi/${id}/hqdefault.jpg` }} style={styles.youtubeImage} accessibilityIgnoresInvertColors />
            <Text style={text('caption')}>Watch on YouTube</Text>
          </Pressable>
        ))}
      </Pressable>
      <View style={[styles.meta, face && styles.metaWithPill]} testID="message-meta">
        {mine ? null : reactions}
        {/* Mine: ··· comes first, at the far end from the pill (pictures hold-1, private-1). */}
        {mine ? options : null}
        {/* My side is the mirror of the coach's (pictures private-1): "Seen", the time, then the pill at the edge. */}
        {showSeen && mine ? <Text style={text('caption')} testID="message-seen">Seen</Text> : null}
        {pending ? (
          pending.state === 'sending' ? (
            <Text style={text('caption')} testID="message-sending">Sending…</Text>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Not sent. Tap to retry"
                testID="message-retry"
                onPress={() => onRetry(item.clientMsgId)}
                style={withPressed(styles.failedTap)}
              >
                <Text style={[text('caption'), styles.failedText]} testID="message-failed">Not sent · Tap to retry</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Delete this message" testID="message-delete" onPress={() => onDelete(item.clientMsgId)} style={withPressed(styles.failedTap)}>
                <Text style={[text('caption'), styles.retry]}>Delete</Text>
              </Pressable>
            </>
          )
        ) : (
          <Text style={text('caption')}>{edited ? `${clockTime(item.createdAt, timeZone)} · ${edited}` : clockTime(item.createdAt, timeZone)}</Text>
        )}
        {showSeen && !mine ? <Text style={text('caption')} testID="message-seen">Seen</Text> : null}
        {mine ? null : options}
        {mine ? reactions : null}
      </View>
      {failed && error ? <Text style={text('caption')}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { maxWidth: '78%', gap: space[1] },
  rowMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  rowTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  // The corner nearest the sender is tucked in (client right, coach left), as in the approved chat mockup.
  bubble: { paddingHorizontal: space[3], paddingVertical: space[2.5], gap: space[2] },
  // My messages on a soft tint; the rest of both bubbles is bubbleStyle (painter-coach).
  bubbleMine: { backgroundColor: palette.mine },
  bubbleFailed: { borderWidth: 2, borderColor: palette.error },
  // Room for the pill, which sits over the bottom edge (mockup `.hasr .bb` and `.rx`).
  bubbleWithPill: { paddingBottom: 15 },
  // Held: clipped at the height the screen leaves for it; the words and photos keep their own height inside.
  heldBubble: { maxWidth: '78%', overflow: 'hidden' },
  heldInside: { paddingHorizontal: space[3], paddingVertical: space[2.5], gap: space[2] },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, width: '100%' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 28, paddingHorizontal: 9, borderRadius: 999, marginTop: -15 },
  pillTheirs: { marginLeft: space[2], marginRight: 2 },
  pillMine: { marginLeft: 2, marginRight: space[2] },
  pillEmoji: { fontSize: 15, letterSpacing: 1 },
  pillCount: { fontSize: 13, fontFamily: fontFamilyFor('sans', 700) },
  metaWithPill: { flexWrap: 'wrap' },
  mineText: { color: palette.text },
  gone: { color: palette.text2, fontStyle: 'italic' },
  photos: { gap: space[1] },
  youtube: { gap: space[1] },
  youtubeImage: { width: 224, height: 126, borderRadius: radius.input, backgroundColor: palette.fill },
  meta: { flexDirection: 'row', gap: space[1], alignItems: 'center' },
  retry: { textDecorationLine: 'underline', color: palette.text },
  failedTap: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[1] },
  failedText: { color: palette.error },
});
