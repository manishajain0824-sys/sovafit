// The Slack-style reaction row on a post: one chip per emoji in use. Pure, so the order, the "mine" flag, the "who"
// list and the labels are unit tested. The reaction rules (one per emoji per person, a tap toggles) stay in @caltracker/shared.
import { commentCountLabel, summarizeReactions, type ReactionKey, type ReactionRow } from '@caltracker/shared';

export type ReactionChip = { key: ReactionKey; emoji: string; label: string; count: number; mine: boolean };

/** One chip per emoji with at least one reaction, most used first (ties keep the fixed emoji order). */
export function reactionChips(rows: readonly ReactionRow[], me: string): ReactionChip[] {
  return summarizeReactions(rows, me)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.count - a.s.count || a.i - b.i)
    .map(({ s }) => ({ key: s.key, emoji: s.emoji, label: s.label, count: s.count, mine: s.mine }));
}

/** Who gave this emoji: "You" first, then the others newest first. Uses the names already loaded with the post. */
export function whoReacted(rows: readonly ReactionRow[], me: string, key: ReactionKey): string[] {
  const s = summarizeReactions(rows, me).find((x) => x.key === key);
  if (!s) return [];
  const others = s.names.filter((_, i) => s.userIds[i] !== me);
  return [...(s.mine ? ['You'] : []), ...others];
}

/** "muscle, 12, you reacted" for VoiceOver. */
export function chipAccessibilityLabel(c: ReactionChip): string {
  return `${c.label}, ${c.count}${c.mine ? ', you reacted' : ''}`;
}

/** The Comment chip: "💬 Comment", or "💬 N" once there are comments. */
export function commentChipLabel(count: number): { text: string; accessibilityLabel: string } {
  return count > 0 ? { text: `💬 ${count}`, accessibilityLabel: commentCountLabel(count) } : { text: '💬 Comment', accessibilityLabel: 'Comment' };
}
