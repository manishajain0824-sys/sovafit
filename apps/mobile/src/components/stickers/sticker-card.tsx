import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View, type HostInstance } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Logo, useReduceMotion } from '@/components/ui';
import { capFirst, type StickerCardData } from '@/lib/sticker-card-logic';
import { stickerImage } from '@/lib/sticker-assets';
import { fontFamilyFor } from '@/theme/fonts';
import { stickerCardColors as C } from '@/theme/theme';
import { placeholderEmoji } from './sticker';

/** The card is drawn at 360 × 450 pt (4:5) and scaled; the saved picture is 1080 × 1350 px. */
export const STICKER_CARD_WIDTH = 360;
export const STICKER_CARD_HEIGHT = 450;
/** The art's size on a 360 pt card: the largest that leaves room for a two-line name and a three-line info row. */
export const STICKER_CARD_ART = 172;
const ART = STICKER_CARD_ART;
/** The white rim: the art drawn 8 times behind itself, tinted and nudged this far each way. */
const RIM = 3.5;
const RIM_OFFSETS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.71, 0.71],
  [-0.71, 0.71],
  [0.71, -0.71],
  [-0.71, -0.71],
];

const SANS_800 = fontFamilyFor('sans', 800);
const SANS_500 = fontFamilyFor('sans', 500);

/**
 * The sticker art with its cream (or gold) rim and a soft drop shadow, `size` points square. Plain images only: the
 * shadow is one more tinted, faded copy (not a view shadow, which iOS redraws on every frame of the reveal's pop and
 * the fallback capture can't draw). `onReady` fires once the art has loaded (the saved picture waits for it).
 */
export function RimmedArt({ stickerKey, size, gold = false, onReady }: { stickerKey: string; size: number; gold?: boolean; onReady?: () => void }) {
  const art = stickerImage(stickerKey, 'lg');
  const rim = gold ? C.gold : C.rim;
  const d = (RIM * size) / ART;
  useEffect(() => {
    if (!art) onReady?.();
  }, [art, onReady]);
  // Explicit sizes: an Image with only absolute insets draws at the art file's own size on iOS.
  const box = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size };
  if (!art) {
    return (
      <View style={[styles.centre, { width: size, height: size }]}>
        <Text allowFontScaling={false} style={{ fontSize: size * 0.55, lineHeight: size * 0.7 }}>
          {placeholderEmoji(stickerKey)}
        </Text>
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size }}>
      <Image
        key={`shadow-${stickerKey}`}
        source={art}
        resizeMode="contain"
        style={[box, styles.artShadow, { tintColor: C.artShadow, transform: [{ translateY: (6 * size) / ART }, { scale: 1.02 }] }]}
      />
      {RIM_OFFSETS.map(([x, y], i) => (
        // Each tinted copy keeps its own key (tinted-image-key.test.ts).
        <Image
          key={`rim-${stickerKey}-${i}`}
          source={art}
          resizeMode="contain"
          style={[box, { tintColor: rim, transform: [{ translateX: x * d }, { translateY: y * d }] }]}
        />
      ))}
      <Image key={`art-${stickerKey}`} source={art} resizeMode="contain" style={box} onLoad={onReady} />
    </View>
  );
}

/** The three motion lines beside the art (or gold stars on a shiny card). */
export function Sparks({ shiny, k, flip }: { shiny: boolean; k: number; flip?: boolean }) {
  return (
    <Svg width={30 * k} height={50 * k} viewBox="0 0 30 50" style={flip ? styles.flip : undefined}>
      {shiny ? (
        <G fill={C.star} stroke={C.ink} strokeWidth={1.4} strokeLinejoin="round">
          <Path d="M16 2 L18.2 9 L25 11 L18.2 13 L16 20 L13.8 13 L7 11 L13.8 9 Z" />
          <Path d="M9 28 L10.4 32.6 L15 34 L10.4 35.4 L9 40 L7.6 35.4 L3 34 L7.6 32.6 Z" />
          <Path d="M23 34 L24 37 L27 38 L24 39 L23 42 L22 39 L19 38 L22 37 Z" />
        </G>
      ) : (
        <G stroke={C.text} strokeWidth={2.6} strokeLinecap="round" fill="none">
          <Path d="M26 8 L14 1" />
          <Path d="M27 25 L9 25" />
          <Path d="M26 42 L14 49" />
        </G>
      )}
    </Svg>
  );
}

/** The speech bubble top right ("NEW STICKER!", "×4", "LEGEND!"). Its words are read in the card's label. */
export function Badge({ lines, gold, k }: { lines: readonly string[]; gold: boolean; k: number }) {
  const two = lines.length > 1;
  const size = (two ? 14 : (lines[0]?.length ?? 0) > 8 ? 13.5 : 16) * k;
  return (
    <View style={[styles.badge, { top: 8 * k, right: 8 * k, width: 98 * k, height: 65 * k }]} testID="sticker-card-badge">
      <Svg width={98 * k} height={65 * k} viewBox="0 0 112 74" style={StyleSheet.absoluteFill}>
        <G transform="rotate(-7 56 37)">
          <Path
            d="M20 12 C40 4 82 4 98 12 C110 18 110 50 100 58 C90 66 62 66 44 64 L26 72 L30 62 C14 58 6 48 7 34 C8 22 12 15 20 12 Z"
            fill={gold ? C.gold : C.rim}
            stroke={C.ink}
            strokeWidth={2.4}
            strokeLinejoin="round"
          />
          <Path d="M100 58 L92 63 C96 56 99 52 105 50 Z" fill={C.bubbleFold} stroke={C.ink} strokeWidth={1.6} strokeLinejoin="round" />
        </G>
        <G stroke={C.accent} strokeWidth={2} strokeLinecap="round">
          <Path d="M104 4 L108 -2" />
          <Path d="M108 10 L114 8" />
        </G>
      </Svg>
      {/* The words are text over the drawing (the bundled font, which SVG text can't be relied on to use). */}
      <View style={[styles.badgeWords, { paddingLeft: 4 * k, paddingBottom: 9 * k, transform: [{ rotate: '-7deg' }] }]}>
        {lines.map((l) => (
          <Text
            key={l}
            allowFontScaling={false}
            // Android draws this font wider and adds font padding, so a long word ("LANDMARK!") was cut at the bubble's
            // right edge (Android device check, 8 Dec 2026): one line, shrunk to fit if it must, no font padding.
            {...(Platform.OS === 'android' ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 } : null)}
            style={[styles.bubbleInk, styles.centreText, { fontFamily: SANS_800, fontSize: size, lineHeight: size * 1.12 }, Platform.OS === 'android' && [styles.badgeLineAndroid, { paddingHorizontal: 2 * k, maxWidth: 86 * k }]]}
          >
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

/**
 * A shiny card's sheen: one soft band of warm light sweeping across the whole card (the mockup's foil), clipped by the
 * card's own rounded corners, so nothing paints outside the art's shape. Still (in the middle) with Reduce Motion.
 */
function CardSheen({ width, height }: { width: number; height: number }) {
  const reduce = useReduceMotion();
  const sweep = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (reduce) {
      sweep.setValue(0.5);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 1, duration: 2200, easing: Easing.inOut((t) => Easing.quad(t)), useNativeDriver: true }),
        Animated.delay(1400),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, sweep]);
  const x = sweep.interpolate({ inputRange: [0, 1], outputRange: [-width, width] });
  return (
    <Animated.View pointerEvents="none" testID="card-sheen" style={[styles.sheen, { width, height, transform: [{ translateX: x }] }]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="sheen" x1="0" y1="0" x2="1" y2="0.45">
            <Stop offset="0.3" stopColor={C.sheen} stopOpacity={0} />
            <Stop offset="0.45" stopColor={C.sheen} stopOpacity={0.35} />
            <Stop offset="0.6" stopColor={C.sheen} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill="url(#sheen)" />
      </Svg>
    </Animated.View>
  );
}

export function InfoIcon({ k }: { k: number }) {
  return (
    <Svg width={26 * k} height={26 * k} viewBox="0 0 26 26">
      <Circle cx={13} cy={13} r={11.5} fill="none" stroke={C.text} strokeWidth={2.2} />
      <Circle cx={13.6} cy={7.6} r={1.7} fill={C.text} />
      <Path d="M11 11.2 h3.2 l-1.6 7.4 h2" fill="none" stroke={C.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * The sticker card (approved mockup, 2026-12-03): the owl logo, the speech-bubble badge, the art with its rim and
 * sparkles, the top line, one number in a pill, the workout's name and the info row. Fixed copper in every theme: it is
 * the picture people save. `width` scales the whole card (360 pt is the design size; height is always 5/4 of it).
 * `art` replaces the art (the reveal wraps it in its pop); `still` leaves out the moving foil (the saved picture).
 */
export const StickerCard = forwardRef<
  HostInstance,
  {
    data: StickerCardData;
    width?: number;
    art?: (node: ReactNode, size: number) => ReactNode;
    still?: boolean;
    testID?: string;
    /** Read before the card (e.g. "New sticker: Giraffe"). */
    labelPrefix?: string;
    /** Replaces the whole VoiceOver label (the reveal's, which drops what its top line already said). */
    label?: string;
    /** Called once the art has loaded. */
    onReady?: () => void;
  }
>(function StickerCard({ data, width = STICKER_CARD_WIDTH, art, still = false, testID = 'sticker-card', labelPrefix, label, onReady }, ref) {
  const k = width / STICKER_CARD_WIDTH;
  const artSize = ART * k;
  const rimmed = <RimmedArt stickerKey={data.stickerKey} size={artSize} gold={data.gold} onReady={onReady} />;
  const t = (size: number, line: number, family = SANS_500) => ({ fontFamily: family, fontSize: size * k, lineHeight: line * k });
  return (
    <View
      ref={ref}
      collapsable={false}
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? (labelPrefix ? `${labelPrefix}. ${data.label}` : data.label)}
      style={[
        styles.card,
        {
          width,
          height: width * (STICKER_CARD_HEIGHT / STICKER_CARD_WIDTH),
          borderRadius: 26 * k,
          paddingTop: 18 * k,
          paddingBottom: 18 * k,
          paddingHorizontal: 20 * k,
        },
      ]}
    >
      <View style={[styles.logo, { top: 18 * k, left: 20 * k }]}>
        <Logo height={21 * k} color={C.text} full />
      </View>
      {data.badge ? <Badge lines={data.badge.lines} gold={data.badge.gold} k={k} /> : null}

      <View style={[styles.art, { marginTop: 30 * k }]}>
        <View style={[styles.spark, { left: 34 * k, marginTop: -30 * k }]}>
          <Sparks shiny={data.shiny} k={k} />
        </View>
        <View style={{ width: artSize, height: artSize }}>
          {art ? art(rimmed, artSize) : rimmed}
                  </View>
        <View style={[styles.spark, { right: 34 * k, marginTop: -30 * k }]}>
          <Sparks shiny={data.shiny} k={k} flip />
        </View>
      </View>

      <Text allowFontScaling={false} style={[styles.ink, styles.centreText, styles.caps, t(14, 17, SANS_800), { marginTop: 13 * k, letterSpacing: 1 * k }]}>
        {data.head}
      </Text>
      <View style={[styles.pillWrap, { marginTop: 7 * k }]}>
        <View style={[styles.pillShadow, { borderRadius: 999, top: 2 * k, bottom: -2 * k }]} />
        <View style={[styles.pill, { borderRadius: 999, paddingTop: 7 * k, paddingBottom: 6 * k, paddingHorizontal: 22 * k }]}>
          <Text
            testID={`${testID}-pill`}
            allowFontScaling={false}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={[styles.ink, styles.centreText, /\d/.test(data.pill) && styles.number, t(31, 34, SANS_800)]}
          >
            {capFirst(data.pill)}
          </Text>
        </View>
      </View>
      {data.sub ? (
        <Text
          testID={`${testID}-sub`}
          allowFontScaling={false}
          numberOfLines={data.subStrong ? 1 : 2}
          adjustsFontSizeToFit={data.subStrong === true}
          minimumFontScale={0.7}
          style={[styles.ink, styles.centreText, data.subStrong ? [styles.number, t(24, 28, SANS_800)] : t(14, 18), { marginTop: 7 * k }]}
        >
          {data.sub}
        </Text>
      ) : null}
      <View style={[styles.rule, { height: 1.5 * k, marginTop: 12 * k }]} />
      <View style={[styles.info, { marginTop: 11 * k, minHeight: 52 * k, gap: 12 * k }]}>
        <InfoIcon k={k} />
        <View style={[styles.bar, { width: 1.5 * k }]} />
        <View style={styles.infoText}>
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.ink, styles.caps, t(13, 16, SANS_800), { letterSpacing: 0.8 * k }]}>
            {data.title}
          </Text>
          <Text testID={`${testID}-info`} allowFontScaling={false} numberOfLines={3} style={[styles.soft, t(13, 17), { marginTop: 2 * k }]}>
            {data.info.map((p, i) =>
              p.bold ? (
                // Bold words stay on one line ("almost 10 times"), as in the mockup.
                <Text key={i} style={{ fontFamily: SANS_800, color: C.accent }}>
                  {p.text.replace(/ /g, '\u00A0')}
                </Text>
              ) : (
                p.text
              ),
            )}
          </Text>
        </View>
      </View>
      {data.shiny && !still ? <CardSheen width={width} height={width * (STICKER_CARD_HEIGHT / STICKER_CARD_WIDTH)} /> : null}
    </View>
  );
});

/**
 * The card as wide as its column allows (up to `maxWidth`), centred: the summary, the Zoo book sheet and the reveal.
 * Nothing is drawn until the column's width is known, so the card never jumps.
 */
export function FitStickerCard({
  maxWidth = 400,
  ...props
}: Omit<React.ComponentProps<typeof StickerCard>, 'width' | 'ref'> & { maxWidth?: number }) {
  const [width, setWidth] = useState(0);
  const w = Math.min(width, maxWidth);
  return (
    <View style={styles.fit} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      {w > 0 ? <StickerCard {...props} width={w} /> : <View style={[styles.placeholder, { maxWidth }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fit: { alignSelf: 'stretch', alignItems: 'center' },
  // The card's own size before the column is measured, so nothing below it moves.
  placeholder: { width: '100%', aspectRatio: STICKER_CARD_WIDTH / STICKER_CARD_HEIGHT },
  card: { backgroundColor: C.card, alignItems: 'center', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: C.edge },
  logo: { position: 'absolute' },
  sheen: { position: 'absolute', left: 0, top: 0 },
  badge: { position: 'absolute', zIndex: 2 },
  badgeWords: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  art: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  artShadow: { opacity: 0.22 },
  spark: { position: 'absolute', top: '50%' },
  flip: { transform: [{ scaleX: -1 }] },
  centre: { alignItems: 'center', justifyContent: 'center' },
  centreText: { textAlign: 'center' },
  badgeLineAndroid: { includeFontPadding: false, textAlignVertical: 'center' },
  ink: { color: C.text },
  soft: { color: C.textSoft },
  bubbleInk: { color: C.ink },
  caps: { textTransform: 'uppercase' },
  number: { fontVariant: ['tabular-nums'] },
  pillWrap: { minWidth: '62%', maxWidth: '100%' },
  pillShadow: { ...StyleSheet.absoluteFill, backgroundColor: C.pillShadow },
  pill: { backgroundColor: C.pill, alignItems: 'center' },
  rule: { alignSelf: 'stretch', backgroundColor: C.line },
  info: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' },
  bar: { alignSelf: 'stretch', backgroundColor: C.line },
  infoText: { flex: 1, minWidth: 0 },
});
