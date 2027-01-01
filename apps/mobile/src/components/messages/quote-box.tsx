import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { accentSmall } from '@caltracker/design-tokens';
import { CloseIcon } from '@/components/ui/icons';
import { MenuIcon } from '@/components/ui/menu-sheet';
import { quoteStyle } from '@/components/ui/painter-coach';
import { leftEdgeLine, painterCardStyle } from '@/components/ui/painter-style';
import { isLargeText } from '@/lib/chat-format';
import type { QuoteView } from '@/lib/reply-logic';
import { italicFont } from '@/theme/italic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const MAX_SCALE = 2;
const LINE_WIDTH = 3.5;

/** The curved accent line down the left edge of a quote or the strip. */
function Edge({ radius }: { radius: number }) {
  const { scheme } = useTheme();
  const edge = leftEdgeLine(radius - 1, LINE_WIDTH, accentSmall[scheme].line);
  return (
    <View pointerEvents="none" style={edge.clip}>
      <View style={edge.line} />
    </View>
  );
}

/** The quoted words on one line: a camera before a photo's, italics for deleted and unavailable. */
function Words({ quote }: { quote: QuoteView }) {
  const { text } = useTheme();
  return (
    <View style={styles.line}>
      {quote.camera ? (
        <View style={styles.camera}>
          <MenuIcon name="camera" color={palette.text2} />
        </View>
      ) : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={[text('body'), styles.words, quote.italic && [styles.italic, italicFont(500)]]}>
        {quote.words}
      </Text>
    </View>
  );
}

function Thumb({ url }: { url: string }) {
  const large = isLargeText(useWindowDimensions().fontScale);
  return <Image source={{ uri: url }} style={large ? styles.thumbLarge : styles.thumb} accessibilityIgnoresInvertColors testID="quote-thumb" />;
}

/** The quote at the top of an answer's bubble. Tapping it goes to the quoted message. */
export function QuoteBox({ quote, mine, onPress, onLongPress, accessibilityActions, onAccessibilityAction }: {
  quote: QuoteView;
  mine: boolean;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
  accessibilityActions?: AccessibilityActionInfo[] | undefined;
  onAccessibilityAction?: ((e: AccessibilityActionEvent) => void) | undefined;
}) {
  const { text, scheme } = useTheme();
  return (
    <Pressable
      testID="message-quote"
      accessible
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`Reply to ${quote.who ?? 'a message'}: ${quote.words}`}
      accessibilityHint={onPress ? 'Goes to that message' : undefined}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.quote, quoteStyle(mine, scheme), pressed && onPress && { opacity: pressedOpacity }]}
    >
      <Edge radius={10} />
      <View style={styles.texts}>
        {quote.who ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={[text('caption'), styles.who]}>{quote.who}</Text>
        ) : null}
        <Words quote={quote} />
      </View>
      {quote.thumbUrl ? <Thumb url={quote.thumbUrl} /> : null}
    </Pressable>
  );
}

/** "Replying to …" over the write box; the x drops the reply, never the words typed. */
export function ReplyStrip({ quote, onCancel }: { quote: QuoteView; onCancel: () => void }) {
  const { text, scheme } = useTheme();
  const a = accentSmall[scheme];
  return (
    <View testID="reply-strip" style={[painterCardStyle('l1', scheme), styles.strip]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wash, { backgroundImage: `linear-gradient(90deg, ${a.gradientFrom}, ${a.gradientTo} 62%)` }]} />
      <Edge radius={16} />
      <View style={styles.texts} accessible accessibilityLabel={`Replying to ${quote.who ?? 'a message'}: ${quote.words}`}>
        <Text numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={[text('caption'), styles.to]}>
          Replying to <Text style={styles.who}>{quote.who ?? 'a message'}</Text>
        </Text>
        <Words quote={quote} />
      </View>
      {quote.thumbUrl ? <Thumb url={quote.thumbUrl} /> : null}
      <Pressable testID="reply-cancel" accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={onCancel} style={({ pressed }) => [styles.cancel, pressed && { opacity: pressedOpacity }]}>
        <View style={styles.cancelRound}>
          <CloseIcon size={14} color={palette.text2} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  quote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, marginHorizontal: -4, marginBottom: 5, paddingTop: 5, paddingRight: 10, paddingBottom: 6, paddingLeft: 14, overflow: 'hidden' },
  texts: { flexShrink: 1, flexGrow: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // The menu icon is 22 pt; the quote's camera is 14.
  camera: { width: 14, height: 14, alignItems: 'center', justifyContent: 'center', transform: [{ scale: 0.64 }] },
  who: { fontSize: 13, lineHeight: 17, fontFamily: fontFamilyFor('sans', 700), color: palette.accentText },
  to: { fontSize: 13, lineHeight: 17, color: palette.text2 },
  words: { flexShrink: 1, fontSize: 14, lineHeight: 18, color: palette.text2 },
  italic: { paddingRight: 3 },
  thumb: { width: 40, height: 40, borderRadius: 8, marginRight: -5, backgroundColor: palette.fill },
  thumbLarge: { width: 64, height: 64, borderRadius: 10, marginRight: -5, backgroundColor: palette.fill },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, marginHorizontal: 2, paddingVertical: 8, paddingLeft: 16, paddingRight: 6, borderRadius: 16 },
  wash: { borderRadius: 15 },
  cancel: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  cancelRound: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
});
