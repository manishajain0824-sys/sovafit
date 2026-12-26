import { forwardRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { INFO_HIT, enlargeLabel, type StickerCardData } from '@/lib/sticker-card-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { radius, space, stickerCardColors as C } from '@/theme/theme';
import { Badge, InfoIcon, RimmedArt, Sparks } from './sticker-card';

const SANS_800 = fontFamilyFor('sans', 800);
const SANS_500 = fontFamilyFor('sans', 500);

/** The art is 38 % of the card's width (approved mock-up), capped so a post stays about 250 pt tall on big phones. */
const ART_SHARE = '38%';
const ART_MAX = 104;

/** The art's size before the card has been measured: 38 % of the card (the window less the screen's and post's side padding), capped. */
export const feedArtGuess = (windowWidth: number): number => Math.floor(Math.min(ART_MAX, 0.38 * Math.max(windowWidth - 64, 0)));
/** The shipped card's bubble, sparkles and info icon, drawn smaller (their design size is the 360 pt card). */
const BADGE_K = 0.82;
const SPARK_K = 0.6;
const INFO_K = 0.88;

/**
 * A sticker post in the Community feed (approved mock-up, 2026-12-04: sovafit-ops/mockups/feed-sticker-card): the
 * sticker card that shipped on 2026-12-03, feed size. The same fixed copper in Light and Dark, the speech bubble, the
 * art with its sparkle lines, the top line and the pill, a rule and the info row. No Sovafit logo (you are already in
 * the app) and no workout name. The whole card is one image for VoiceOver, read once; the "i" is only a picture.
 * With `onInfo` the "i" is a button (44 pt hit area) and the picture part of the card is the one VoiceOver image, so the button stays reachable.
 * The shiny sheen is left out: a moving band on every shiny post in a scrolling list is too much.
 */
export const FeedStickerCard = forwardRef<ComponentRef<typeof Pressable>, { data: StickerCardData; testID?: string; onInfo?: () => void; onEnlarge?: () => void; bare?: boolean }>(function FeedStickerCard(
  { data, testID = 'feed-sticker-card', onInfo, onEnlarge, bare },
  enlargeRef,
) {
  // Drawn from the first frame at a good guess, then at the measured size: the art never waits on (or is lost to) a layout event.
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const art = measured > 0 ? measured : feedArtGuess(windowWidth);
  const picture = (
    <>
      {data.badge ? <Badge lines={data.badge.lines} gold={data.badge.gold} k={BADGE_K} /> : null}
      <View style={styles.artRow}>
        <Sparks shiny={data.shiny} k={SPARK_K} />
        {/* The box keeps its square from the first frame; the art is drawn at once and corrected when measured. */}
        <View style={styles.artBox} onLayout={(e) => setMeasured(Math.floor(e.nativeEvent.layout.width))} testID={`${testID}-art`}>
          <RimmedArt stickerKey={data.stickerKey} size={art} gold={data.gold} />
        </View>
        <Sparks shiny={data.shiny} k={SPARK_K} flip />
      </View>

      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.ink, styles.centreText, styles.caps, styles.head]}>
        {data.head}
      </Text>
      <View style={styles.pillWrap}>
        <View style={styles.pillShadow} />
        <View style={styles.pill}>
          <Text
            testID={`${testID}-pill`}
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[styles.ink, styles.centreText, styles.number, styles.pillText]}
          >
            {data.pill}
          </Text>
        </View>
      </View>
    </>
  );
  return (
    <View
      testID={testID}
      accessible={!onInfo}
      accessibilityRole={onInfo ? undefined : 'image'}
      accessibilityLabel={onInfo ? undefined : data.label}
      style={[styles.card, bare ? styles.bare : { borderRadius: radius.card }, { paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[3] }]}
    >
      {onEnlarge ? (
        <Pressable
          ref={enlargeRef}
          testID={`${testID}-enlarge`}
          onPress={onEnlarge}
          // A swipe in the gallery must never open it: the press only shows once the finger has rested, and a scroll cancels it.
          unstable_pressDelay={150}
          accessibilityRole="button"
          accessibilityLabel={enlargeLabel(data.label)}
        >
          {picture}
        </Pressable>
      ) : (
        // Nothing to tap (the new-post preview): a plain picture, or VoiceOver would call it "dimmed".
        <View accessible={!!onInfo} accessibilityRole={onInfo ? 'image' : undefined} accessibilityLabel={onInfo ? data.label : undefined}>
          {picture}
        </View>
      )}
      <View style={styles.rule} />
      <View style={styles.info}>
        {onInfo ? (
          <Pressable
            testID={`${testID}-info-button`}
            accessibilityRole="button"
            accessibilityLabel="About this card"
            accessibilityHint="Opens an explanation"
            hitSlop={INFO_HIT}
            onPress={onInfo}
          >
            <InfoIcon k={INFO_K} />
          </Pressable>
        ) : (
          <InfoIcon k={INFO_K} />
        )}
        <View style={styles.bar} />
        <View style={styles.infoText} accessibilityElementsHidden={!!onInfo} importantForAccessibility={onInfo ? 'no-hide-descendants' : 'auto'}>
          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.ink, styles.caps, styles.title]}>
            {data.title}
          </Text>
          <Text testID={`${testID}-info`} maxFontSizeMultiplier={1.3} style={[styles.soft, styles.body]}>
            <InfoParts parts={data.info} />
          </Text>
        </View>
      </View>
    </View>
  );
});

/** The info sentence's pieces, the bold part in the card's orange. Also used under the big sticker. */
export function InfoParts({ parts }: { parts: StickerCardData['info'] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.bold ? (
          // Short bold phrases ("almost 10 times") stay on one line; a long one ("personal bests on 3
          // exercises") must wrap inline with the sentence, not jump to its own line.
          <Text key={i} style={{ fontFamily: SANS_800, color: C.accent }}>
            {p.text.length <= 18 ? p.text.replace(/ /g, '\u00A0') : p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: C.edge },
  // On a gallery page that supplies the colour edge to edge: no card edge, corners or fill of its own.
  bare: { backgroundColor: 'transparent', borderWidth: 0 },
  artRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  artBox: { width: ART_SHARE, maxWidth: ART_MAX, aspectRatio: 1 },
  ink: { color: C.text },
  soft: { color: C.textSoft },
  centreText: { textAlign: 'center' },
  caps: { textTransform: 'uppercase' },
  number: { fontVariant: ['tabular-nums'] },
  head: { fontFamily: SANS_800, fontSize: 12, lineHeight: 15, letterSpacing: 1, marginTop: 6 },
  // As wide as its words, at least 62 % of the card, never wider than it (320 pt phones): the font shrinks first.
  pillWrap: { alignSelf: 'center', minWidth: '62%', maxWidth: '100%', marginTop: 6 },
  pillShadow: { ...StyleSheet.absoluteFill, top: 3, bottom: -3, borderRadius: 999, backgroundColor: C.pillShadow },
  pill: { backgroundColor: C.pill, borderRadius: 999, alignItems: 'center', paddingTop: 6, paddingBottom: 7, paddingHorizontal: 18 },
  pillText: { fontFamily: SANS_800, fontSize: 24, lineHeight: 28 },
  rule: { alignSelf: 'stretch', height: StyleSheet.hairlineWidth * 2, backgroundColor: C.line, marginTop: 12 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 9 },
  bar: { alignSelf: 'stretch', width: 1.5, backgroundColor: C.line },
  infoText: { flex: 1, minWidth: 0 },
  title: { fontFamily: SANS_800, fontSize: 12, lineHeight: 15, letterSpacing: 0.8 },
  body: { fontFamily: SANS_500, fontSize: 13, lineHeight: 17, marginTop: 1 },
});
