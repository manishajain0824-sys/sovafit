import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Alert, Pressable, type ColorValue, StyleSheet, Text, View, type StyleProp, type ViewStyle, type HostInstance } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { commentColors } from '@/theme/comment-colors';
import {
  applyReactionChange,
  invertReactionChange,
  reactionButtonLabel,
  reactionTap,
  summarizeReactions,
  whoReactedLabel,
  type ReactionKey,
  type ReactionRow,
} from '@caltracker/shared';
import { setReaction, type ReactionTarget } from '@/lib/community-api';
import { QUICK_REACTION, feedChipSummary } from '@/lib/reaction-bubble-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { ReactionTrigger } from './reaction-bubble';

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

/**
 * Reactions on one post or comment: the rows as shown (my taps show at once and roll back on an error), and the
 * controls to render. Each reaction toggles for me on its own; I can keep several (unchanged rules, @caltracker/shared).
 * `feedChip` is the feed's one chip (a tap toggles 💪, press and hold opens the bubble); `bar` is the post page's
 * per-emoji chips with "+ React", which opens the same bubble.
 */
export function useReactions(opts: { target: ReactionTarget; rows: ReactionRow[]; me: string; onChanged: () => void; avoidRef?: RefObject<HostInstance | null> }) {
  const { target, rows, me, onChanged, avoidRef } = opts;
  const { text, radius, space, scheme } = useTheme();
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
  const chip = feedChipSummary(shown, me);
  const feedChip = (style: StyleProp<ViewStyle>) => (
    <ReactionTrigger
      testID="reaction-pill"
      mine={mine}
      onTap={() => toggle(QUICK_REACTION)}
      onPick={toggle}
      accessibilityLabel={chip.accessibilityLabel}
      accessibilityHint={chip.accessibilityHint}
      style={[style, chip.mine && styles.mine, { borderRadius: radius.pill }]}
    >
      <Text style={text('sectionHeading')} testID="reaction-pill-text">
        {chip.text}
      </Text>
    </ReactionTrigger>
  );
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
    feedChip,
    bar: (
      <ReactionBar rows={shown} me={me} onToggle={toggle}>
        <ReactionTrigger
          testID="reaction-add"
          mine={mine}
          onTap={(open) => open()}
          onPick={toggle}
          accessibilityLabel="Add a reaction"
          accessibilityHint="Opens the reactions"
          style={[styles.chip, styles.chipPart, styles.addChip, { borderRadius: radius.pill, paddingHorizontal: space[3] }]}
        >
          <Text style={text('sectionHeading')}>+ React</Text>
        </ReactionTrigger>
      </ReactionBar>
    ),
  };
}

/** Each used reaction with its count (highlighted when I reacted), then "+ React" (`children`). */
function ReactionBar({ rows, me, onToggle, children }: { rows: ReactionRow[]; me: string; onToggle: (key: ReactionKey) => void; children: ReactNode }) {
  const { text, space, radius } = useTheme();
  const summary = summarizeReactions(rows, me);
  return (
    <View style={[styles.bar, { gap: space[2] }]} testID="reaction-bar">
      {summary.map((s) => (
        <View key={s.key} style={[styles.chip, { borderRadius: radius.pill }, s.mine && styles.mine]} testID={`reaction-${s.key}`}>
          <Pressable
            testID={`reaction-${s.key}-toggle`}
            accessibilityRole="button"
            accessibilityState={{ selected: s.mine }}
            accessibilityLabel={reactionButtonLabel(s)}
            onPress={() => onToggle(s.key)}
            style={({ pressed }) => [styles.chipPart, { paddingLeft: space[3], paddingRight: space[1] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={text('body')}>{s.emoji}</Text>
          </Pressable>
          <Pressable
            testID={`reaction-${s.key}-count`}
            accessibilityRole="button"
            accessibilityLabel={whoReactedLabel(s)}
            onPress={() => Alert.alert(`${s.emoji} Reacted with ${s.label}`, s.names.join('\n'))}
            style={({ pressed }) => [styles.chipPart, { paddingLeft: space[1], paddingRight: space[3] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={text('sectionHeading')}>{s.count}</Text>
          </Pressable>
        </View>
      ))}
      {children}
    </View>
  );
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
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: palette.surface, borderWidth: 1.5, borderColor: palette.border, overflow: 'hidden' },
  chipPart: { minHeight: 44, minWidth: 22, justifyContent: 'center' },
  // The chip is a row: centre the label vertically too.
  addChip: { alignItems: 'center' },
  mine: { backgroundColor: palette.mine, borderColor: palette.brand, borderWidth: 1.5 },
});
