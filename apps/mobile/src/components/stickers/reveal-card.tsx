import { useMemo, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { buttonMinHeight } from '@caltracker/design-tokens';
import { Toast } from '@/components/ui';
import type { RevealCardView } from '@/lib/awards-logic';
import { lateShinyMotion, revealMotion, revealTier } from '@/lib/reveal-motion';
import { revealCardLabel } from '@/lib/sticker-card-logic';
import { useSaveOnDemand } from '@/lib/use-save-card';
import { palette, pressedOpacity, revealGhostBorder, space as SPACE, stickerTheme } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { RevealStage, useRevealMotion } from './reveal-stage';
import { OffScreen, ShareCard } from './share-card';
import { STICKER_CARD_ART, STICKER_CARD_WIDTH, StickerCard } from './sticker-card';

/** The card's widest on the reveal (iPad): a little over its design size. */
const REVEAL_CARD_MAX = 420;

/**
 * One reveal card on the dark full screen: the whole sticker card (approved mockup, 2026-12-03, head coach's choice),
 * its sticker popping in (the "A, Pop" motion with its tier's extra, reveal-motion.ts) with one haptic, then Save image
 * and Continue. The card is the same one the summary shows and "Save image" saves.
 */
export function RevealCard({
  card,
  buttonTitle = 'Continue',
  onContinue,
  onShare,
  waiting = false,
  reduceMotion,
  screenReader,
}: {
  card: RevealCardView;
  /** Reduce Motion as read before the card mounted; a later change doesn't replay the card. */
  reduceMotion: boolean;
  /** VoiceOver on: the text shows at once (no fade), so nothing holds up its announcement. */
  screenReader: boolean;
  buttonTitle?: string;
  onContinue: () => void;
  /** Share to the community (the workout's card); absent when there is nothing to share yet. */
  onShare?: () => void;
  /** The server hasn't answered yet: more cards may follow. */
  waiting?: boolean;
}) {
  const { text, space, radius, device } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.min(screenWidth - 2 * SPACE[4], REVEAL_CARD_MAX);
  // The pop is drawn at the card's art size.
  const size = (STICKER_CARD_ART * cardWidth) / STICKER_CARD_WIDTH;
  // The saved copy is drawn only once Save image is tapped, so it costs nothing during the pop.
  const { shot, mounted: shotOn, onReady, saving, save, toast, clearToast } = useSaveOnDemand();

  // Each card is mounted fresh (key = card.id), so the pop and its haptic play once per card. The motion is fixed at
  // mount: a ladder card the server then makes shiny only gains the twinkles (and the foil), with no second pop or
  // haptic. Continue never waits for any of it.
  const [mount] = useState(() => ({ tier: revealTier(card), reduce: reduceMotion, screenReader }));
  const motion = useMemo(() => revealMotion(mount.tier, mount.reduce), [mount]);
  const tierNow = revealTier(card);
  const late = useMemo(() => lateShinyMotion(mount.tier, tierNow, mount.reduce), [mount, tierNow]);
  const run = useRevealMotion(motion, size);
  const lateRun = useRevealMotion(late, size);

  return (
    <Animated.View
      style={[styles.fill, { paddingHorizontal: space[4], paddingVertical: space[4], gap: space[3] }, run.layer('screen')]}
      testID="reveal-card"
    >
      {/* The card scrolls (small phones); the buttons below stay pinned and always reachable. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {card.card ? (
          // The old reveal's words stay: the lead ("Surprise!", "A Legend appears!") above the card, the fun fact below;
          // the card itself says the rest (what was lifted, new or again, why it was earned).
          <Text style={[text('sectionHeading'), styles.light, { marginBottom: space[3] }]} testID="reveal-lead">
            {card.lead}
          </Text>
        ) : null}
        {card.card ? (
          <StickerCard
            data={card.card}
            width={cardWidth}
            testID="reveal-sticker-card"
            label={revealCardLabel(card.lead, card.headline, card.card)}
            art={(node, size) => (
              <View style={[styles.stage, { left: (size - size * stickerTheme.burstScale) / 2, top: (size - size * stickerTheme.burstScale) / 2 }]}>
                <RevealStage run={run} late={lateRun} size={size}>
                  {node}
                </RevealStage>
              </View>
            )}
          />
        ) : (
          // A card with no sticker (none today): its headline alone.
          <Text style={[text('screenTitle'), styles.light]} accessibilityRole="header" testID="reveal-headline">
            {card.headline}
          </Text>
        )}
        {card.card && card.fact ? (
          <Text style={[text('body'), styles.light, styles.fact, { marginTop: space[3], maxWidth: cardWidth }]} testID="reveal-fact">
            {card.fact}
          </Text>
        ) : null}
      </ScrollView>

      <View style={{ gap: space[2] }}>
        {waiting ? (
          <Text style={[text('caption'), styles.dim, styles.centerText]}>Checking for surprises…</Text>
        ) : null}
        {card.card ? (
          // Save image and Share side by side (approved mockup).
          <View style={[styles.row, { gap: space[2.5] }]}>
            <Pressable
              testID="reveal-save-image"
              accessibilityRole="button"
              accessibilityState={{ busy: saving }}
              onPress={() => void save()}
              style={({ pressed }) => [
                styles.button,
                styles.ghost,
                styles.flex,
                { borderRadius: radius.pill, minHeight: buttonMinHeight[device], opacity: pressed || saving ? pressedOpacity : 1 },
              ]}
            >
              <Text style={[text('button'), styles.light]}>Save image</Text>
            </Pressable>
            {onShare ? (
              <Pressable
                testID="reveal-share"
                accessibilityRole="button"
                onPress={onShare}
                style={({ pressed }) => [
                  styles.button,
                  styles.ghost,
                  styles.flex,
                  { borderRadius: radius.pill, minHeight: buttonMinHeight[device], opacity: pressed ? pressedOpacity : 1 },
                ]}
              >
                <Text style={[text('button'), styles.light]}>Share</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {/* The kit's primary button is ink on ink here, so the dark screen gets a copper one. */}
        <Pressable
          testID="reveal-continue"
          accessibilityRole="button"
          onPress={onContinue}
          style={({ pressed }) => [
            styles.button,
            styles.primary,
            { borderRadius: radius.pill, minHeight: buttonMinHeight[device], opacity: pressed ? pressedOpacity : 1 },
          ]}
        >
          <Text style={[text('button'), { color: palette.onBrand }]}>{buttonTitle}</Text>
        </Pressable>
      </View>
      <Toast message={toast} onHide={clearToast} testID="reveal-save-toast" />
      {card.card && shotOn ? (
        <OffScreen>
          <ShareCard ref={shot} data={card.card} onReady={onReady} />
        </OffScreen>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  flex: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  stage: { position: 'absolute' },
  light: { color: palette.brandDot, textAlign: 'center' },
  dim: { color: palette.brandDot, opacity: stickerTheme.dimOpacity },
  centerText: { textAlign: 'center' },
  fact: { opacity: stickerTheme.factOpacity },
  button: { alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: palette.brand },
  ghost: { borderWidth: 1.5, borderColor: revealGhostBorder },
});
