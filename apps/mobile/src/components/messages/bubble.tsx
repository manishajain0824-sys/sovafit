import { useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ColorValue } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { deletedLine, editedLabel, messageYoutubeIds, thumbPathOf, type DeletedBy, type Message, type OutboxItem, type ReactionPillFace } from '@caltracker/shared';
import { QuoteBox } from '@/components/messages/quote-box';
import { SharpPhoto } from '@/components/photo/sharp-photo';
import { bubbleEdge, bubbleFill, bubbleStyle, chatAvatarStyle, litBubbleStyle, reactionPillStyle } from '@/components/ui/painter-coach';
import { CHAT_SCALE, clockTime, isLargeText, timeWrapped } from '@/lib/chat-format';
import type { QuoteView } from '@/lib/reply-logic';
import { initials } from '@/lib/workouts';
import { italicFont } from '@/theme/italic';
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
  /** The name the initials come from, when `sender` has a title in front ("Coach Sam"). */
  initialsOf?: string | undefined;
  /** The sender's profile picture (signed link); initials show when it is missing or cannot load. */
  avatarUrl?: string | undefined;
  /** Whose message a screen reader says the options are for, when there is no `sender` (the coach in the private chat). */
  from?: string | undefined;
  /** A group chat: others' messages carry the name (first of a run) and keep room for initials (shown by the last). */
  group?: boolean | undefined;
  /** First and last bubble of one person's run (lib/chat-runs.ts). */
  first?: boolean | undefined;
  last?: boolean | undefined;
  /** Opens the press and hold menu (also a screen reader's action). Not given: nothing to offer for this message. */
  onLongPress?: (() => void) | undefined;
  /** Lifted out of the chat by press and hold: the bubble alone, no taller than this (it fades out below it). */
  heldMaxHeight?: number | undefined;
  /** Being edited: outlined (picture edit-1). */
  lit?: boolean | undefined;
  /** Just jumped to (a tapped quote): outlined the same way for a moment. */
  flash?: boolean | undefined;
  /** The message this one answers, drawn at the top of the bubble. */
  quote?: QuoteView | null | undefined;
  /** Goes to the quoted message; not given when there is nowhere to go. */
  onOpenQuote?: (() => void) | undefined;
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

/** A chat photo, filling its box. */
function BubblePhoto({ full, thumb }: { full: string | undefined; thumb: string | undefined }) {
  return <SharpPhoto full={full} thumb={thumb} size={PHOTO_SIZE} fit="cover" radius={11} testID="message-photo" />;
}

const PHOTO_SIZE = { width: 220, height: 170 };

/** The reactions pill: the emojis and, from two people up, their number. Sits over the bubble's bottom edge. */
function ReactionPill({ face, onOpen }: { face: ReactionPillFace; onOpen: (() => void) | undefined }) {
  const { text, scheme } = useTheme();
  const look = reactionPillStyle(face.mine, scheme);
  const inside = (
    <>
      <Text style={styles.pillEmoji} maxFontSizeMultiplier={PILL_MAX_SCALE}>{face.emojis.join('')}</Text>
      {face.countLabel ? <Text style={[text('caption'), styles.pillCount, look.count]} maxFontSizeMultiplier={PILL_MAX_SCALE}>{face.countLabel}</Text> : null}
    </>
  );
  const style = [styles.pill, look.face];
  if (!onOpen) return <View accessible accessibilityRole="text" accessibilityLabel={face.label} testID="message-reactions" style={style}>{inside}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${face.label}. Show who reacted`} testID="message-reactions" onPress={onOpen} hitSlop={PILL_SLOP} style={({ pressed }) => [style, pressed && { opacity: pressedOpacity }]}>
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

/** The curved tail of the last bubble of a run: an 18 x 20 box whose x = 10 is the bubble's outer edge (mine; theirs is mirrored). */
function Tail({ mine, fill, edge }: { mine: boolean; fill: string; edge: ColorValue }) {
  return (
    <View testID="bubble-tail" pointerEvents="none" style={[styles.tail, mine ? styles.tailMine : styles.tailTheirs]}>
      <Svg width={18} height={20} viewBox="0 0 18 20">
        <Path d="M0,0 H9.5 V8 C9.5,16 12.5,19.5 17.5,19.5 H0 Z" fill={fill} />
        <Path d="M9.5,0 V8 C9.5,16 12.5,19.5 17.5,19.5 H0" fill="none" stroke={edge} strokeWidth={1} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

/** The largest text draws the pill at about 1.5 times (picture big-1), so it still fits under a short bubble. */
const PILL_MAX_SCALE = CHAT_SCALE.pill;
/** Drawn 24 pt tall; the slop makes the target 44 pt. */
const PILL_SLOP = { top: 10, bottom: 10, left: 4, right: 4 };

/** A space the line may break at, then the time's words kept together: the room the time takes after the last line. */
const roomFor = (words: string) => `\u2003${words.replace(/ /g, '\u00a0')}`;

/**
 * One message in the cleaner chat (pictures 2, 5 and 6): name (group, first of a run), photos, text and YouTube cards,
 * with the time ("Edited", "Seen", or Sending…) inside the bubble at the bottom right. A message not sent keeps
 * Tap to retry and Delete under it. A deleted message is one grey line; reactions are a pill over the bubble's bottom
 * edge, on the sender's side. The menu opens by press and hold, or a screen reader's action.
 */
export function Bubble({ item, sender, initialsOf, avatarUrl, from, group, first = true, last = true, onLongPress: hold, mine, seen, timeZone, urls, error, onRetry, onDelete, onOpenPhoto, pill, onOpenReactions, heldMaxHeight, lit: editing, flash, quote, onOpenQuote }: BubbleProps) {
  const { text, scheme } = useTheme();
  const lit = editing || flash;
  // How tall the held message would be unclipped, to know whether it fades out.
  const [fullHeight, setFullHeight] = useState(0);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  // Which words, time and text size the time did not fit after (it then has a short row of its own).
  const [wrappedFor, setWrappedFor] = useState<string | null>(null);
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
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
  const held = heldMaxHeight !== undefined;
  const time = pending ? (pending.state === 'sending' ? 'Sending…' : null) : clockTime(item.createdAt, timeZone);
  const stamp = time && edited ? `${edited} · ${time}` : time;
  const seenWords = showSeen ? ' · Seen' : '';
  // The words, top to bottom; the time sits after the last of them, unless a YouTube card comes after.
  const lines = [
    ...(goneLine ? [{ words: goneLine, grey: true }] : []),
    ...(!removed && item.body ? [{ words: item.body, grey: false }] : []),
    ...(expired && !removed ? [{ words: 'Photo no longer kept', grey: true }] : []),
  ];
  const timeAfterWords = lines.length > 0 && youtube.length === 0;
  const timeKey = `${lines[lines.length - 1]?.words}|${stamp}${seenWords}|${fontScale}`;
  const dropped = timeAfterWords && wrappedFor === timeKey;
  // The screen reader's way to what a long press does, on each thing of the message it can land on.
  const options =
    onLongPress && !held
      ? {
          accessibilityActions: [{ name: 'options', label: mine ? 'Message options, your message' : `Message options, from ${sender ?? from ?? 'a member'}` }],
          onAccessibilityAction: onLongPress,
        }
      : null;

  const meta = stamp ? (
    <View
      testID="message-meta"
      {...(!timeAfterWords && options ? { accessible: true, accessibilityLabel: `${stamp}${seenWords}`, ...options } : null)}
      style={[
        styles.meta,
        dropped
          ? [styles.metaDrop, large && styles.metaDropLarge, shownPhotos.length > 0 && styles.metaDropPhoto]
          : timeAfterWords
            ? [styles.metaCorner, shownPhotos.length > 0 && styles.metaCornerPhoto]
            : [styles.metaRow, shownPhotos.length > 0 && styles.metaRowPhoto],
      ]}
    >
      <Text style={[text('caption'), styles.time]} maxFontSizeMultiplier={CHAT_SCALE.small} testID={pending ? 'message-sending' : undefined}>{stamp}</Text>
      {showSeen ? <Text style={[text('caption'), styles.time]} maxFontSizeMultiplier={CHAT_SCALE.small} testID="message-seen" accessibilityLabel="Seen">{seenWords}</Text> : null}
    </View>
  ) : null;

  const inside = (
    <>
      {/* The name once, in the first bubble of a run. */}
      {!mine && first && sender ? (
        <Text style={[text('caption'), styles.name, shownPhotos.length > 0 && styles.namePhoto]} maxFontSizeMultiplier={CHAT_SCALE.small}>{sender}</Text>
      ) : null}
      {shownPhotos.length > 0 ? (
        <View style={styles.photos}>
          {shownPhotos.map((p, i) =>
            held ? (
              <BubblePhoto key={i} full={p.full} thumb={p.thumb} />
            ) : (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`Open photo ${i + 1}`}
                {...options}
                disabled={!p.full}
                onPress={() => p.full && onOpenPhoto(p.full)}
                onLongPress={onLongPress}
                style={({ pressed }) => [pressed && { opacity: pressedOpacity }]}
              >
                <BubblePhoto full={p.full} thumb={p.thumb} />
              </Pressable>
            ),
          )}
        </View>
      ) : null}
      {quote && !removed ? <QuoteBox quote={quote} mine={mine} onPress={held ? undefined : onOpenQuote} onLongPress={held ? undefined : onLongPress} {...options} /> : null}
      <View>
        {lines.map((line, i) => (
          <View
            key={i}
            accessible
            // Later bubbles of a run have no name on screen: a screen reader still says who it is from.
            accessibilityLabel={!mine && !first && sender ? `${sender}: ${line.words}` : line.words}
            {...options}
          >
            <Text
              style={[text('body'), styles.words, line.grey && [styles.gone, italicFont(500)], shownPhotos.length > 0 && styles.wordsPhoto]}
              maxFontSizeMultiplier={CHAT_SCALE.words}
              selectable={!onLongPress && !held}
              {...(timeAfterWords && !dropped && i === lines.length - 1 && stamp
                ? { onTextLayout: (e: { nativeEvent: { lines: { text: string }[] } }) => timeWrapped(e.nativeEvent.lines, `${stamp}${seenWords}`) && setWrappedFor(timeKey) }
                : null)}
            >
              {line.words}
              {timeAfterWords && !dropped && i === lines.length - 1 && stamp ? (
                <Text style={[text('caption'), styles.time, styles.timeRoom]} maxFontSizeMultiplier={CHAT_SCALE.small} testID="message-time-room">{roomFor(`${stamp}${seenWords}`)}</Text>
              ) : null}
            </Text>
          </View>
        ))}
        {timeAfterWords ? meta : null}
      </View>
      {held
        ? null
        : youtube.map((id) => (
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
      {timeAfterWords ? null : meta}
    </>
  );
  const box = [styles.bubble, large && styles.bubbleLarge, shownPhotos.length > 0 && styles.bubblePhoto, quote && !removed && styles.bubbleQuoted];
  // The tail takes the edge the bubble is drawn with: the failed and edited outlines go round it too.
  const tailEdge = failed ? palette.error : lit ? String(litBubbleStyle(scheme).borderColor) : bubbleEdge(mine, scheme);

  if (held) {
    return (
      <View style={[styles.heldBubble, bubbleStyle(mine, scheme, false), { maxHeight: heldMaxHeight }]} testID="message-held">
        <View style={box} onLayout={(e) => setFullHeight(e.nativeEvent.layout.height)}>{inside}</View>
        {fullHeight > heldMaxHeight ? <Fade color={bubbleFill(mine, scheme)} /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs, { marginTop: first ? 13 : 6, maxWidth: large ? '92%' : '84%' }]} testID={pending ? 'message-pending' : 'message'}>
      {/* The initials give their width to the words at the largest text (the name is still on the first bubble). */}
      {group && !mine && !large ? (
        <View
          testID="message-initials"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.initials, chatAvatarStyle(scheme), !last && styles.hidden, face && styles.initialsWithPill]}
        >
          {last && avatarUrl && failedAvatar !== avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.senderPhoto} onError={() => setFailedAvatar(avatarUrl)} accessible={false} testID="message-sender-photo" />
          ) : last ? (
            <Text style={[text('caption'), styles.initialsText]} maxFontSizeMultiplier={1}>{initials(initialsOf ?? sender ?? '')}</Text>
          ) : null}
        </View>
      ) : null}
      <View style={[styles.column, mine ? styles.columnMine : styles.columnTheirs]}>
        <Pressable
          testID="message-bubble"
          accessible={false}
          onLongPress={onLongPress}
          style={[box, bubbleStyle(mine, scheme, last), failed && styles.bubbleFailed, lit && litBubbleStyle(scheme)]}
        >
          {/* First, so the words and the time paint over it: it reaches inside the bubble's corner. */}
          {last ? <Tail mine={mine} fill={bubbleFill(mine, scheme)} edge={tailEdge} /> : null}
          {inside}
        </Pressable>
        {face ? <ReactionPill face={face} onOpen={onOpenReactions} /> : null}
        {failed && pending ? (
          <View style={styles.failedRow}>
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
          </View>
        ) : null}
        {failed && error ? <Text style={text('caption')}>{error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  rowMine: { alignSelf: 'flex-end', justifyContent: 'flex-end' },
  // The wider gap keeps the initials clear of the tail.
  rowTheirs: { alignSelf: 'flex-start', gap: 10 },
  column: { flexShrink: 1 },
  columnMine: { alignItems: 'flex-end' },
  columnTheirs: { alignItems: 'flex-start' },
  initials: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  senderPhoto: { width: 25, height: 25, borderRadius: 13 },
  initialsWithPill: { marginBottom: 18 },
  initialsText: { fontSize: 11, fontFamily: fontFamilyFor('sans', 700), color: palette.text },
  hidden: { opacity: 0 },
  // The look of the bubble itself (colour, edge, corners) is bubbleStyle (painter-coach).
  bubble: { paddingTop: 6, paddingHorizontal: 10, paddingBottom: 7 },
  bubbleLarge: { paddingTop: 8, paddingHorizontal: 13, paddingBottom: 9 },
  tail: { position: 'absolute', bottom: -1, width: 18, height: 20 },
  tailMine: { right: -9 },
  tailTheirs: { left: -9, transform: [{ scaleX: -1 }] },
  bubblePhoto: { width: 228, paddingTop: 3, paddingHorizontal: 3, paddingBottom: 3 },
  // A long quote is one line of text, far wider than the screen: hold the bubble to its column.
  bubbleQuoted: { maxWidth: '100%' },
  bubbleFailed: { borderWidth: 2, borderColor: palette.error },
  name: { marginBottom: 1, fontSize: 13, lineHeight: 18, fontFamily: fontFamilyFor('sans', 700), color: palette.accentText },
  namePhoto: { paddingTop: 2, paddingHorizontal: 7, paddingBottom: 3 },
  words: { fontSize: 16, lineHeight: 21, color: palette.text },
  wordsPhoto: { paddingTop: 5, paddingHorizontal: 7, paddingBottom: 2 },
  gone: { color: palette.text2 },
  time: { fontSize: 11, lineHeight: 13, color: palette.text2 },
  // Android paints a nested 'transparent' (colour 0) as if no colour were given, so the time showed twice: alpha 1 of 255.
  timeRoom: { color: Platform.OS === 'android' ? '#00000001' : 'transparent' },
  meta: { flexDirection: 'row' },
  metaCorner: { position: 'absolute', right: -3, bottom: -1 },
  metaCornerPhoto: { right: 5, bottom: 1 },
  metaDrop: { alignSelf: 'flex-end', marginTop: 2, marginRight: -3, marginBottom: -2 },
  metaDropLarge: { marginTop: 3, marginBottom: -3 },
  metaDropPhoto: { marginRight: 5, marginBottom: 1 },
  metaRow: { alignSelf: 'flex-end', marginTop: 4, marginRight: -2, marginBottom: -2 },
  metaRowPhoto: { marginTop: 8, marginRight: 4, marginBottom: 1 },
  // Held: clipped at the height the screen leaves for it; the words and photos keep their own height inside.
  heldBubble: { maxWidth: '78%', overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, width: '100%' },
  // Over the bubble's bottom edge, on the sender's side (the column's alignment).
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24, paddingHorizontal: 9, borderRadius: 999, marginTop: -5, marginHorizontal: 14, zIndex: 2 },
  pillEmoji: { fontSize: 13, letterSpacing: 1 },
  pillCount: { fontSize: 13, fontFamily: fontFamilyFor('sans', 700) },
  photos: { gap: space[1] },
  youtube: { gap: space[1] },
  youtubeImage: { width: 224, height: 126, borderRadius: radius.input, backgroundColor: palette.fill },
  failedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1], alignItems: 'center' },
  retry: { textDecorationLine: 'underline', color: palette.text },
  failedTap: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[1] },
  failedText: { color: palette.error },
});
