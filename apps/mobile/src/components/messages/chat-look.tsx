import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { cardLevels, colors, shadow } from '@caltracker/design-tokens';
import { chatGlow } from '@/components/ui/painter-coach';
import { heroGlowImage } from '@/components/ui/painter-style';
import { CHAT_SCALE } from '@/lib/chat-format';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// What both chats share of the polished look: the floating header and write box, the page's glows and the day chip.

/** The two soft glows of the chat page: top right and bottom left. First child of the list's own box. */
export function ChatBackdrop() {
  const { scheme } = useTheme();
  const glow = chatGlow(scheme);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.backdrop}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="chat-glow" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor={glow.color} stopOpacity={glow.opacity} />
            <Stop offset="0.7" stopColor={glow.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="100%" cy="0%" rx="120%" ry="60%" fill="url(#chat-glow)" />
        <Ellipse cx="0%" cy="100%" rx="90%" ry="50%" fill="url(#chat-glow)" />
      </Svg>
    </View>
  );
}

/** "Today", "Yesterday" or a date, in a small chip between the messages. */
export function DayPill({ label }: { label: string }) {
  const { text, scheme } = useTheme();
  return (
    <View style={[styles.day, { borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] }]}>
      <Text style={[text('caption'), styles.dayText]} maxFontSizeMultiplier={CHAT_SCALE.small}>{label}</Text>
    </View>
  );
}

/** The page colour fading out: messages disappear under the header and the write box instead of meeting a bar. */
function Fade({ edge, scheme }: { edge: 'top' | 'bottom'; scheme: 'light' | 'dark' }) {
  const bg = colors[scheme].bg;
  return (
    <View
      pointerEvents="none"
      style={[styles.fade, edge === 'top' ? styles.underHeader : styles.overFooter, { backgroundImage: `linear-gradient(${edge === 'top' ? 180 : 0}deg, ${bg}, ${bg}00)` }]}
    />
  );
}

/**
 * The header floating over the list: the round back button and the title pill, then anything under them (the
 * no-connection banner). `onHeight` is what the list has to clear. No fade while a message is held: the dimmed layer
 * ends exactly where the header does.
 */
export function ChatHeader({ back, children, below, scrim, held, onHeight }: { back: ReactNode; children: ReactNode; below?: ReactNode; scrim: ReactNode; held: boolean; onHeight: (height: number) => void }) {
  const { scheme } = useTheme();
  return (
    <View pointerEvents="box-none" style={styles.header} onLayout={(e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)}>
      <View style={styles.solid}>
        <View style={styles.headerRow}>
          {back}
          {children}
        </View>
        {scrim}
      </View>
      {below}
      {held ? null : <Fade edge="top" scheme={scheme} />}
    </View>
  );
}

/** The title pill's own look: the kit hero edge and corner glow on the card. */
export function useTitlePill(large: boolean) {
  const { scheme } = useTheme();
  const lv = cardLevels[scheme];
  return [
    styles.pill,
    large && styles.pillLarge,
    { borderColor: lv.heroBorder, backgroundImage: heroGlowImage(scheme), boxShadow: `${shadow.sm[scheme]}, inset 0px 1px 0px ${lv.highlight}` },
  ];
}

/** The back button on the floating header: a card circle with a hairline. */
export function useChatRoundStyle() {
  const { scheme } = useTheme();
  return { backgroundColor: palette.card, borderWidth: 1, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] };
}

/** The two lines inside the title pill. */
export function ChatTitle({ name, sub, nameTestID }: { name: string; sub: string | null; nameTestID?: string }) {
  const { text } = useTheme();
  return (
    <View style={styles.titles}>
      <Text style={[text('sectionHeading'), styles.name]} testID={nameTestID} numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{name}</Text>
      {sub ? <Text style={[text('caption'), styles.sub]} numberOfLines={1} maxFontSizeMultiplier={CHAT_SCALE.small}>{sub}</Text> : null}
    </View>
  );
}

/** The write box floating over the bottom of the list. */
export function ChatFooter({ children, held, onHeight }: { children: ReactNode; held: boolean; onHeight: (height: number) => void }) {
  const { scheme } = useTheme();
  return (
    <View style={styles.footer} onLayout={(e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)}>
      {held ? null : <Fade edge="bottom" scheme={scheme} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: palette.bg },
  day: { alignSelf: 'center', backgroundColor: palette.card, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5, marginTop: 14, marginBottom: 6 },
  dayText: { fontSize: 13, lineHeight: 17, fontFamily: fontFamilyFor('sans', 700), color: palette.text },
  header: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5 },
  solid: { backgroundColor: palette.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2 },
  fade: { position: 'absolute', left: 0, right: 0 },
  underHeader: { top: '100%', height: 30 },
  overFooter: { bottom: '100%', height: 20 },
  pill: { flex: 1, minHeight: 52, borderRadius: 999, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 7, paddingRight: 16, paddingVertical: 4, backgroundColor: palette.card },
  pillLarge: { borderRadius: 30, paddingLeft: 8, paddingRight: 18, paddingVertical: 8 },
  titles: { flex: 1, minWidth: 0, justifyContent: 'center' },
  name: { fontSize: 17, lineHeight: 21 },
  sub: { fontSize: 13, lineHeight: 17, color: palette.text2 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 5, backgroundColor: palette.bg },
});
