import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { commentColors } from '@/theme/comment-colors';
import { chipAccessibilityLabel, commentChipLabel, type ReactionChip } from '../../lib/reaction-chips';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import type { ReactionKey } from '@caltracker/shared';
import { shadow } from '@caltracker/design-tokens';

/**
 * The Slack-style reaction row (MJ, 19 Dec): one chip per emoji in use (emoji and count; mine filled with the accent
 * tint and outlined), then the "+" chip (`add`), then the Comment chip on the right. Wraps onto a second line when busy.
 * A tap toggles my reaction; press and hold lists who gave that emoji. Every chip is at least 44 pt high.
 */
export function ReactionChipRow({
  chips,
  onToggle,
  onWho,
  add,
  commentCount,
  onOpenComments,
  toWriteBox = false,
}: {
  chips: ReactionChip[];
  onToggle: (key: ReactionKey) => void;
  onWho: (key: ReactionKey) => void;
  /** The "+" chip, which opens the strip of six. */
  add: ReactNode;
  /** Omitted on the post's own page, where the comments are right below. */
  commentCount?: number;
  onOpenComments?: () => void;
  /** On the opened post, Comment puts the cursor in the write box instead of opening the post. */
  toWriteBox?: boolean;
}) {
  const { text, radius, space, scheme } = useTheme();
  const colors = commentColors(scheme);
  const comment = commentCount === undefined ? null : commentChipLabel(commentCount);
  return (
    <View style={[styles.row, { gap: space[2] }]} testID="reaction-bar">
      {chips.map((c) => (
        <Pressable
          key={c.key}
          testID={`reaction-${c.key}-toggle`}
          accessibilityRole="button"
          accessibilityState={{ selected: c.mine }}
          accessibilityLabel={chipAccessibilityLabel(c)}
          accessibilityHint={c.mine ? 'Double-tap to remove your reaction. Press and hold to see who reacted.' : 'Double-tap to react. Press and hold to see who reacted.'}
          onPress={() => onToggle(c.key)}
          onLongPress={() => onWho(c.key)}
          style={({ pressed }) => [
            styles.chip,
            { borderRadius: radius.pill, paddingHorizontal: space[3], backgroundColor: palette.fill, boxShadow: shadow.sm[scheme] },
            c.mine && { backgroundColor: colors.mine, borderColor: colors.mineEdge },
            pressed && { opacity: pressedOpacity },
          ]}
        >
          <Text style={styles.emoji}>{c.emoji}</Text>
          <Text style={[text('sectionHeading'), styles.count, c.mine && { color: colors.accent }]}>{c.count}</Text>
        </Pressable>
      ))}
      {add}
      {comment ? (
        <Pressable
          testID="comments-button"
          accessibilityRole="button"
          accessibilityLabel={`${comment.accessibilityLabel}. ${toWriteBox ? 'Write a comment.' : 'Opens the post.'}`}
          onPress={onOpenComments}
          style={({ pressed }) => [styles.chip, styles.comment, { borderRadius: radius.pill, paddingHorizontal: space[3], backgroundColor: palette.fill, boxShadow: shadow.sm[scheme] }, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={text('sectionHeading')}>{comment.text}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  // A transparent 1.5 outline on every chip, so "mine" changes colour without moving anything. The soft shadow.sm
  // (ui-rules 8: every chip) is added where the chip is drawn, as it follows Light or Dark.
  chip: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1.5, borderColor: 'transparent' },
  emoji: { fontSize: 16 },
  count: { fontVariant: ['tabular-nums'], fontFamily: fontFamilyFor('sans', 700) },
  comment: { marginLeft: 'auto' },
});
