import { useRef, useState, type RefObject } from 'react';
import { Alert, Pressable, type ColorValue, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { commentColors } from '@/theme/comment-colors';
import {
  applyReactionChange,
  invertReactionChange,
  reactionButtonLabel,
  reactionTap,
  summarizeReactions,
  REACTIONS,
  type ReactionKey,
  type ReactionRow,
} from '@caltracker/shared';
import { setReaction, type ReactionTarget } from '@/lib/community-api';
import { reactionChips, whoReacted } from '@/lib/reaction-chips';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { shadow } from '@caltracker/design-tokens';
import { ReactionTrigger } from './reaction-bubble';
import { ReactionChipRow } from './reaction-row';

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

/**
 * Reactions on one post or comment: the rows as shown (my taps show at once and roll back on an error), and the
 * controls to render. Each reaction toggles for me on its own; I can keep several (unchanged rules, @caltracker/shared).
 * `row` is a post's Slack-style chip row; `inline` is a comment's action row.
 */
export function useReactions(opts: { target: ReactionTarget; rows: ReactionRow[]; me: string; onChanged: () => void; avoidRef?: RefObject<HostInstance | null> }) {
  const { target, rows, me, onChanged, avoidRef } = opts;
  const { text, radius, scheme } = useTheme();
  const [shown, setShown] = useState(rows);
  const [seen, setSeen] = useState(rows);
  // The server's answer wins once the screen reloads.
  if (seen !== rows) {
    setSeen(rows);
    setShown(rows);
  }

  // Saves run one after another per emoji (a fast tap-tap sends add, then remove, in that order), and the screen
  // reloads only once every save has finished, so the server and what is shown never end up apart.
  const queues = useRef(new Map<ReactionKey, Promise<void>>());
  const pending = useRef(0);
  const toggle = (key: ReactionKey) => {
    const change = reactionTap(shown, { userId: me, name: 'You' }, key, new Date().toISOString());
    setShown((rows) => applyReactionChange(rows, change));
    pending.current += 1;
    const previous = queues.current.get(key) ?? Promise.resolve();
    const next = previous.then(() =>
      setReaction(target, key, change.op === 'add').catch((e: unknown) => {
        // Undo only this tap: other taps made since then stay.
        setShown((rows) => applyReactionChange(rows, invertReactionChange(change)));
        Alert.alert(errorText(e));
      }),
    );
    queues.current.set(key, next);
    void next.finally(() => {
      pending.current -= 1;
      if (queues.current.get(key) === next) queues.current.delete(key);
      if (pending.current === 0) onChanged();
    });
  };

  const mine = new Set(shown.filter((r) => r.userId === me).map((r) => r.reaction));
  const colors = commentColors(scheme);
  const summary = summarizeReactions(shown, me);
  /**
   * A comment's reaction controls in its action row (threaded comments): "React" alone, or each used reaction as a chip with
   * its count ("mine" outlined and filled) and a smiley that adds another. Tap or press and hold opens the picker.
   */
  const inline = (
    <View style={styles.inline} testID="reaction-bar">
      {summary.length === 0 ? (
        <ReactionTrigger testID="reaction-add" mine={mine} onTap={(open) => open()} onPick={toggle} avoidRef={avoidRef} accessibilityLabel="React" accessibilityHint="Opens the reactions" style={styles.inlineButton}>
          <Smiley color={palette.text2} />
          <Text style={[text('caption'), styles.inlineLabel]}>React</Text>
        </ReactionTrigger>
      ) : (
        <>
          {summary.map((s) => (
            <Pressable
              key={s.key}
              testID={`reaction-${s.key}-toggle`}
              accessibilityRole="button"
              accessibilityState={{ selected: s.mine }}
              accessibilityLabel={reactionButtonLabel(s)}
              onPress={() => toggle(s.key)}
              onLongPress={() => Alert.alert(`${s.emoji} Reacted with ${s.label}`, s.names.join('\n'))}
              hitSlop={{ top: 8, bottom: 8 }}
              style={({ pressed }) => [
                styles.rc,
                { borderRadius: radius.pill },
                s.mine && { backgroundColor: colors.mine, borderColor: colors.mineEdge, borderWidth: 1.5 },
                pressed && { opacity: pressedOpacity },
              ]}
            >
              <Text style={styles.rcEmoji}>{s.emoji}</Text>
              <Text style={[styles.rcCount, { color: s.mine ? colors.accent : palette.text2 }]}>{s.count}</Text>
            </Pressable>
          ))}
          {/* At least 44 wide (design review): the smiley is the way to add another reaction. */}
          <ReactionTrigger testID="reaction-add" mine={mine} onTap={(open) => open()} onPick={toggle} avoidRef={avoidRef} accessibilityLabel="Add a reaction" accessibilityHint="Opens the reactions" style={styles.inlineAdd}>
            <Smiley color={palette.text2} />
          </ReactionTrigger>
        </>
      )}
    </View>
  );
  return {
    /** The rows as shown, my taps included. */
    rows: shown,
    inline,
    /** The post's Slack-style row: a chip per emoji, "+", and (given a count) the Comment chip. */
    row: (comments?: { count: number; onOpen?: () => void; toWriteBox?: boolean }) => (
      <ReactionChipRow
        chips={reactionChips(shown, me)}
        onToggle={toggle}
        onWho={(key) => {
          const info = REACTIONS.find((r) => r.key === key)!;
          Alert.alert(`${info.emoji} Reacted with ${info.label}`, whoReacted(shown, me, key).join('\n'));
        }}
        add={
          <ReactionTrigger
            testID="reaction-add"
            mine={mine}
            onTap={(open) => open()}
            onPick={toggle}
            accessibilityLabel="Add a reaction"
            accessibilityHint="Opens the six reactions"
            style={[styles.addChip, { borderRadius: radius.pill, backgroundColor: palette.fill, boxShadow: shadow.sm[scheme] }]}
          >
            <Smiley color={palette.text2} />
            <Text style={[text('sectionHeading'), styles.plus]}>+</Text>
          </ReactionTrigger>
        }
        commentCount={comments?.count}
        onOpenComments={comments?.onOpen}
        toWriteBox={comments?.toWriteBox}
      />
    ),
  };
}

function Smiley({ color }: { color: ColorValue }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 20 20" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Circle cx={10} cy={10} r={8} />
      <Path d="M6.8 11.6c.8 1.4 2 2.1 3.2 2.1s2.4-.7 3.2-2.1" />
      <Circle cx={7.6} cy={8} r={0.4} />
      <Circle cx={12.4} cy={8} r={0.4} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', height: 28 },
  // 44 high touch targets inside a 28 high row (the vertical margins give the height back).
  inlineButton: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, minWidth: 44, marginVertical: -8, paddingHorizontal: 8, marginLeft: -8 },
  inlineAdd: { alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44, marginVertical: -8 },
  inlineLabel: { fontFamily: fontFamilyFor('sans', 700) },
  rc: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 9, marginRight: 6, borderWidth: 1.5, borderColor: 'transparent' },
  rcEmoji: { fontSize: 15 },
  rcCount: { fontSize: 13, fontFamily: fontFamilyFor('sans', 700) },
  // The "+" chip: at least 44 x 44.
  plus: { color: palette.text2, marginLeft: 2 },
  addChip: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
});
