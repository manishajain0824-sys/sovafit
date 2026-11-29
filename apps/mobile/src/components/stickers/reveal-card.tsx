import { useMemo } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { buttonMinHeight } from '@caltracker/design-tokens';
import { LEGEND_PILL, type RevealCardView } from '@/lib/awards-logic';
import { useReduceMotion } from '@/components/ui';
import { revealMotion, revealTier } from '@/lib/reveal-motion';
import { legendGold, onLegendGold, palette, pressedOpacity, stickerTheme, tierTagText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { RevealStage, useRevealMotion } from './reveal-stage';
import { Sticker } from './sticker';

/**
 * One reveal card on the dark full screen: what you lifted, "that's about", the sticker popping in (the "A, Pop"
 * motion with its tier's extra, reveal-motion.ts) with one haptic, its name, a lime "NEW" pill (or the count in the name), the fun fact and Continue.
 */
export function RevealCard({
  card,
  buttonTitle = 'Continue',
  onContinue,
  waiting = false,
}: {
  card: RevealCardView;
  buttonTitle?: string;
  onContinue: () => void;
  /** The server hasn't answered yet: more cards may follow. */
  waiting?: boolean;
}) {
  const { text, space, radius, device } = useTheme();
  const size = stickerTheme.revealSize[device];

  const reduce = useReduceMotion();
  const tier = revealTier(card);
  const motion = useMemo(() => revealMotion(tier, reduce), [tier, reduce]);
  // Each card is mounted fresh (key = card.id), so the pop and its haptic play once per card. Text and Continue
  // don't wait for it.
  const run = useRevealMotion(motion, size);

  return (
    <Animated.View
      style={[styles.fill, { padding: space[6], gap: space[4] }, run.layer('screen')]}
      testID="reveal-card"
    >
      {/* The card scrolls (small phones, large text); Continue below stays pinned and always reachable. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { gap: space[4] }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.center, { gap: space[2] }]}>
          <Text
            style={[text('sectionHeading'), styles.light]}
            testID="reveal-lead"
          >
            {card.lead}
          </Text>
          {card.lead2 ? (
            <Text style={[text('caption'), styles.dim]}>{card.lead2}</Text>
          ) : null}
        </View>

        <View style={styles.center}>
          <RevealStage motion={motion} run={run} size={size}>
          {card.stickerKey ? (
            <Sticker stickerKey={card.stickerKey} size={size} shiny={card.shiny} />
          ) : (
            <Text
              style={[
                text('bigNumber'),
                styles.light,
                { fontSize: size / 2, lineHeight: size / 1.8 },
              ]}
            >
              🏆
            </Text>
          )}
          </RevealStage>
        </View>

        <View style={[styles.center, { gap: space[3] }]}>
          <Text
            style={[text('screenTitle'), styles.light]}
            accessibilityRole="header"
            testID="reveal-headline"
          >
            {card.headline}
          </Text>
          {card.pill ? (
            <View
              style={[
                styles.pill,
                card.pill === LEGEND_PILL ? { backgroundColor: legendGold } : null,
                {
                  borderRadius: radius.pill,
                  paddingHorizontal: space[4],
                  paddingVertical: space[1],
                },
              ]}
            >
              <Text
                style={[text('caption'), styles.pillText, card.pill === LEGEND_PILL ? styles.legendPillText : null]}
                testID="reveal-pill"
              >
                {card.pill}
              </Text>
            </View>
          ) : null}
          {card.reason ? (
            <Text style={[text('sectionHeading'), styles.light]} testID="reveal-reason">
              {card.reason}
            </Text>
          ) : null}
          {card.fact ? (
            <Text style={[text('body'), styles.light, styles.fact]}>
              {card.fact}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      <View style={{ gap: space[2] }}>
        {waiting ? (
          <Text style={[text('caption'), styles.dim, styles.fact]}>
            Checking for surprises…
          </Text>
        ) : null}
        {/* The kit's primary button is ink on ink here, so the dark screen gets a lime one. */}
        <Pressable
          testID="reveal-continue"
          accessibilityRole="button"
          onPress={onContinue}
          style={({ pressed }) => [
            styles.button,
            {
              borderRadius: radius.pill,
              minHeight: buttonMinHeight[device],
              opacity: pressed ? pressedOpacity : 1,
            },
          ]}
        >
          <Text style={[text('button'), { color: palette.onBrand }]}>{buttonTitle}</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'space-between' },
  center: { alignItems: 'center' },
  light: { color: palette.brandDot, textAlign: 'center' },
  dim: { color: palette.brandDot, opacity: stickerTheme.dimOpacity, textAlign: 'center' },
  button: {
    backgroundColor: palette.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fact: { textAlign: 'center', opacity: stickerTheme.factOpacity },
  pill: { backgroundColor: palette.brand },
  pillText: { color: palette.onBrand },
  legendPillText: { color: onLegendGold, ...tierTagText },
});
