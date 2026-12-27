// Painter G4 (P12) coach inbox styles: coach screen buttons, chat bubbles and Send, notification switches. Pure functions of the design tokens.
import { cardLevels, colors, radius, shadow, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';

/** The Coach screen's big pills (mockup `.big2`): filled primary, or card with a primary border; the count pill inverts. */
export function bigButtonStyle(tone: 'primary' | 'secondary', scheme: ThemeName): { face: ViewStyle; label: TextStyle; pill: ViewStyle; pillText: TextStyle } {
  const c = colors[scheme];
  const lv = cardLevels[scheme];
  if (tone === 'primary')
    return { face: { backgroundColor: c.primary, boxShadow: shadow.md[scheme] }, label: { color: c.onPrimary }, pill: { backgroundColor: c.onPrimary }, pillText: { color: c.copperText } };
  return {
    face: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primary, boxShadow: shadow.sm[scheme] },
    label: { color: c.text },
    pill: { backgroundColor: lv.nest, borderWidth: 1, borderColor: lv.nestBd },
    pillText: { color: c.text },
  };
}

/** A chat bubble (mockup `.bb`): the corner nearest the sender is tucked in. Mine keeps the soft tint the caller sets. */
export function bubbleStyle(mine: boolean, scheme: ThemeName): ViewStyle {
  const lv = cardLevels[scheme];
  const base: ViewStyle = { borderRadius: 20, borderWidth: 1, boxShadow: shadow.sm[scheme] };
  return mine ? { ...base, borderColor: colors[scheme].divider, borderBottomRightRadius: 6 } : { ...base, backgroundColor: colors[scheme].card, borderColor: lv.edge, borderBottomLeftRadius: 6 };
}

/** A bubble's own fill as a plain colour: the held message fades into it when it is too tall (picture hold-1). */
export function bubbleFill(mine: boolean, scheme: ThemeName): string {
  return mine ? colors[scheme].mine : colors[scheme].card;
}

/** The message being edited: outlined in the primary colour (picture edit-1). */
export function litBubbleStyle(scheme: ThemeName): ViewStyle {
  return { borderWidth: 1.5, borderColor: colors[scheme].primary };
}

/**
 * The reactions pill under a chat bubble (chat actions, mockup `.rx`): on the card with the card edge; when one of the
 * reactions is mine, the selected tint with a 2 px selected edge and a stronger number.
 */
export function reactionPillStyle(mine: boolean, scheme: ThemeName): { face: ViewStyle; count: TextStyle } {
  const c = colors[scheme];
  const base: ViewStyle = { boxShadow: shadow.sm[scheme] };
  return mine
    ? { face: { ...base, backgroundColor: c.selectedTint, borderWidth: 2, borderColor: c.selectedEdge }, count: { color: c.text } }
    : { face: { ...base, backgroundColor: c.card, borderWidth: 1.5, borderColor: cardLevels[scheme].edge }, count: { color: c.text2 } };
}

/** Send (mockup `.sendb`): primary with shadow; with nothing to send, a flat fill with a muted label. */
export function sendButtonStyle(ready: boolean, scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return ready
    ? { box: { backgroundColor: c.primary, boxShadow: shadow.md[scheme] }, text: { color: c.onPrimary } }
    : { box: { backgroundColor: c.fill }, text: { color: c.text2 } };
}

/** A settings switch (mockup `.sw`): on is primary. */
export function switchStyle(on: boolean, scheme: ThemeName): { track: ViewStyle; knob: ViewStyle } {
  const c = colors[scheme];
  return on
    ? { track: { backgroundColor: c.primary, borderColor: c.primary, alignItems: 'flex-end' }, knob: { backgroundColor: c.onPrimary } }
    : { track: { backgroundColor: c.fill, borderColor: cardLevels[scheme].edge, alignItems: 'flex-start' }, knob: { backgroundColor: c.text2 } };
}

/** A conversation in the Chats list: its own card with the edge hairline. */
export function chatRowStyle(scheme: ThemeName): ViewStyle {
  return { backgroundColor: colors[scheme].card, borderColor: cardLevels[scheme].edge, borderWidth: 1, borderRadius: radius.card, boxShadow: shadow.sm[scheme] };
}

/** The All / Unread / Groups pills: the picked one on the selected tint, the others like small cards. */
export function filterPillStyle(on: boolean, scheme: ThemeName): { face: ViewStyle; label: TextStyle } {
  const c = colors[scheme];
  return on
    ? { face: { backgroundColor: c.selectedTint, borderWidth: 1.5, borderColor: c.selectedEdge, boxShadow: shadow.sm[scheme] }, label: { color: c.accentText } }
    : { face: { backgroundColor: c.card, borderWidth: 1, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] }, label: { color: c.text2 } };
}
