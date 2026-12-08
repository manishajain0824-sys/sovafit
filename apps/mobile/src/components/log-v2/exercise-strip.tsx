// Logger v2: a superset's exercise strip (approved mock-up v16). One bigger card for the current exercise (picture,
// "A1 of 2", name, •••), with side cards peeking in from the SAME superset only (shared sideCards: no wrap-around; a
// 2-exercise superset shows only the next card on the right, 3 or more the previous on the left too). A sideways swipe
// moves a step either way (the step body's swipe in logger-v2-pages.tsx), also out of the superset. VoiceOver: the card is adjustable (swipe up / down).
//
// The strip is a gallery (owner, 2 Dec 2026; lib/logger-v2-strip-morph.ts): while the step slides (finger, Next / Prev,
// auto-advance, a side-card tap) the strip stays on screen and the card coming in grows into the big card while the big
// card shrinks into the other side slot. Every card is laid out at the big card's box and only moved, scaled and faded
// (native driver), so nothing is laid out again during a move.
import { useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { SideCard } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { V2_MAX_WIDTH, isCompact, stripSizes, type StripSizes } from '@/lib/logger-v2-layout';
import {
  bigBoxOpacity,
  bigBoxScaleX,
  bigBoxScaleY,
  bigContentOpacity,
  bigContentScale,
  bigWidth,
  cardOpacity,
  cardX,
  morphU,
  pinX,
  sideBoxScaleX,
  sideBoxScaleY,
  sideContentOpacity,
  sideContentScale,
  stripOpacity,
  type MorphWays,
  type Range,
  type StripGeometry,
} from '@/lib/logger-v2-strip-morph';
import { fontFamilyFor } from '@/theme/fonts';
import { chipOnEdge, palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { FitName } from './fit-name';
import { MoreButton } from './more-button';
import { SwapButton } from './swap-button';
import { PlayBadge } from './play-badge';
import { StripMotionContext } from './strip-motion';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

/** A neighbour of the step in the same superset, as the gallery draws it (side card and big card). */
export type StripNeighbour = { key: string; card: SideCard; tag: string; detail: ExerciseDetail | undefined };

type Geo = StripGeometry & { big: number };
/** Any animated number (a value, an interpolation, a sum): all interpolate the same way. */
type Node = Animated.Value | Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition | Animated.AnimatedMultiplication;

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
const ri = (v: Node, r: Range): Animated.AnimatedInterpolation<number> => (v as { interpolate: (c: Range) => Animated.AnimatedInterpolation<number> }).interpolate(r);
/** Only before / after the centre (a card's face for the left or the right slot). */
const LEFT_HALF: Range = { inputRange: [-0.001, 0], outputRange: [1, 0], extrapolate: 'clamp' };
const RIGHT_HALF: Range = { inputRange: [0, 0.001], outputRange: [0, 1], extrapolate: 'clamp' };

/** A side card's face: "R2" (its round), its colour number, ✓ once that round is ticked, and its name. */
function SideFace({ card, side }: { card: SideCard; side: 'left' | 'right' }) {
  const { logText: text } = useTheme();
  const left = side === 'left';
  const dot = <ExerciseDot index={card.number - 1} accessible={false} sized={{ dot: 17, numeral: 10 }} />;
  const round = (
    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.round]}>
      R{card.round}
    </Text>
  );
  const ok = card.done ? (
    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.ok]}>
      ✓
    </Text>
  ) : null;
  return (
    <>
      <View style={[styles.tabTop, !left && styles.tabTopRight]}>
        {left ? <ChevronIcon size={12} direction="left" /> : round}
        {dot}
        {left ? round : <ChevronIcon size={12} direction="right" />}
        {ok}
      </View>
      <FitName name={card.name} fontSize={11.5} lineHeight={13.5} lines={2} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tabName, !left && styles.right]} />
    </>
  );
}

/** The big card's face: picture (How to), "A1 of 2", name, •••. `live`: the real one (touches, test ids). */
function BigFace({
  live,
  name,
  number,
  tag,
  detail,
  sizes,
  onHowTo,
  onMore,
  onSwap,
}: {
  live: boolean;
  name: string;
  number: number;
  tag: string;
  detail: ExerciseDetail | undefined;
  sizes: StripSizes;
  onHowTo: () => void;
  onMore: (() => void) | null;
  /** The icon-only Swap beside •••; null hides it. */
  onSwap: (() => void) | null;
}) {
  const { logText: text, space } = useTheme();
  return (
    <View style={[styles.bigFace, { gap: sizes.pad, paddingLeft: sizes.pad }]}>
      <View>
        <ExerciseThumb name={name} detail={detail} testID={live ? 'strip-thumb' : 'strip-thumb-ghost'} size={sizes.thumb} rounded={sizes.thumbRadius} onPress={live ? onHowTo : undefined} />
        <PlayBadge />
        <View style={styles.thumbDot} pointerEvents="none">
          <ExerciseDot index={number - 1} accessible={false} sized={{ dot: 20, numeral: 11 }} />
        </View>
      </View>
      <View style={[styles.flex, { paddingRight: onMore ? 0 : space[2] }]}>
        {/* The tag shares its line with ⇄ and ••• side by side (design review, 8 Dec), so the name below keeps the
            card's full width and never breaks inside a word. */}
        <View style={styles.tagRow}>
          <Pressable onPress={live ? onHowTo : undefined} style={styles.flex} accessible={false}>
            <Text testID={live ? 'strip-current-tag' : undefined} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tag]}>
              {tag}
            </Text>
          </Pressable>
          {onMore ? (
            <>
              {onSwap ? <SwapButton testID={live ? 'strip-swap' : 'strip-swap-ghost'} onPress={live ? onSwap : () => undefined} /> : null}
              <MoreButton testID={live ? 'strip-more' : 'strip-more-ghost'} label={`More for ${name}: swap, add, superset or remove`} onPress={live ? onMore : () => undefined} />
            </>
          ) : null}
        </View>
        <Pressable onPress={live ? onHowTo : undefined} accessible={false} style={{ paddingRight: sizes.pad }}>
          <FitName
            testID={live ? 'strip-current-name' : undefined}
            name={name}
            fontSize={sizes.name}
            lineHeight={sizes.nameLine}
            lines={sizes.nameLines}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={[text('body'), styles.name]}
          />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One card of the gallery, laid out at the big card's box and moved to its slot position `p` (lib/logger-v2-strip-morph):
 * a side box under a big box, each with its face, cross-fading as it moves between a side slot and the centre. Only
 * the real cards at rest take touches and are read by VoiceOver; the faces drawn for the morph are hidden.
 */
function MorphCard({
  p,
  geo,
  leftShown,
  big,
  bigLive,
  bigA11y,
  sideLeft,
  sideRight,
  sidePress,
  sideLabel,
  sideTestID,
}: {
  p: Node;
  geo: Geo;
  leftShown: boolean;
  big: ReactNode;
  bigLive: boolean;
  bigA11y?: object;
  /** Its face at the left slot (p < 0) and at the right slot (p > 0); one of them may be null (never there). */
  sideLeft: ReactNode;
  sideRight: ReactNode;
  sidePress: (() => void) | null;
  sideLabel: string;
  sideTestID: string | undefined;
}) {
  const { space, radius, hairline } = useTheme();
  const st = useMemo(() => {
    const faceOpacity = ri(p, sideContentOpacity);
    return {
      card: { opacity: ri(p, cardOpacity(leftShown)), transform: [{ translateX: ri(p, cardX(geo)) }] },
      sideBox: { transform: [{ scaleX: ri(p, sideBoxScaleX(geo)) }, { scaleY: ri(p, sideBoxScaleY(geo)) }] },
      sideFace: { transform: [{ scale: ri(p, sideContentScale(geo)) }] },
      faceLeft: { opacity: Animated.multiply(faceOpacity, ri(p, LEFT_HALF)) },
      faceRight: { opacity: Animated.multiply(faceOpacity, ri(p, RIGHT_HALF)) },
      bigBox: { opacity: ri(p, bigBoxOpacity), transform: [{ scaleX: ri(p, bigBoxScaleX(geo)) }, { scaleY: ri(p, bigBoxScaleY(geo)) }] },
      bigFace: { opacity: ri(p, bigContentOpacity), transform: [{ scale: ri(p, bigContentScale(geo)) }] },
    };
  }, [p, geo, leftShown]);
  const tabRect = { left: (geo.big - geo.tabWidth) / 2, top: (geo.card - geo.tab) / 2, width: geo.tabWidth, height: geo.tab };
  const face = (content: ReactNode, opacity: object) =>
    content ? (
      <Animated.View pointerEvents={sidePress ? 'box-none' : 'none'} style={[styles.fillAbs, opacity]}>
        <Pressable
          testID={sideTestID}
          onPress={sidePress ?? undefined}
          disabled={!sidePress}
          accessible={!!sidePress}
          accessibilityRole="button"
          accessibilityLabel={sideLabel}
          {...(sidePress ? {} : hidden)}
          style={({ pressed }) => [styles.tabFace, { paddingHorizontal: space[2], gap: 3 }, pressed && { opacity: pressedOpacity }]}
        >
          {content}
        </Pressable>
      </Animated.View>
    ) : null;
  return (
    <Animated.View pointerEvents="box-none" style={[styles.cardSlot, { left: geo.tabWidth + geo.gap, width: geo.big, height: geo.card }, st.card]}>
      <Animated.View pointerEvents="none" style={[styles.abs, styles.sideBox, tabRect, st.sideBox]} />
      <Animated.View pointerEvents="box-none" style={[styles.abs, tabRect, st.sideFace]}>
        {face(sideLeft, st.faceLeft)}
        {face(sideRight, st.faceRight)}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.fillAbs, styles.bigBox, hairline(), { borderRadius: radius.button }, st.bigBox]} />
      <Animated.View pointerEvents={bigLive ? 'box-none' : 'none'} style={[styles.fillAbs, st.bigFace]} {...(bigLive ? bigA11y : hidden)}>
        {big}
      </Animated.View>
    </Animated.View>
  );
}

export function ExerciseStrip({
  left,
  right,
  self,
  prevCard,
  nextCard,
  leftShown,
  prevName,
  nextName,
  name,
  number,
  tag,
  detail,
  onPrev,
  onNext,
  onHowTo,
  onMore,
  onSwap = null,
}: {
  left: SideCard | null;
  right: SideCard | null;
  /** The step itself as a side card (what it turns into as it moves out to a side slot). */
  self: SideCard;
  /** The previous / next step if it is in the same superset (drawn for the morph even when not shown at rest). */
  prevCard: StripNeighbour | null;
  nextCard: StripNeighbour | null;
  /** The left slot is used (3 or more exercises); a 2-exercise superset shows only the next card. */
  leftShown: boolean;
  /** The step before / after on the whole path (the swipe), null at the ends. */
  prevName: string | null;
  nextName: string | null;
  name: string;
  /** Its place in the superset (1, 2, 3). */
  number: number;
  /** "A1 of 2". */
  tag: string;
  detail: ExerciseDetail | undefined;
  onPrev: () => void;
  onNext: () => void;
  /** The picture or the name: How to (video and steps). */
  onHowTo: () => void;
  /** •••: Swap exercise / + Add exercise; null hides it (read only). */
  onMore: (() => void) | null;
  /** The icon-only Swap beside •••; null hides it (read only). */
  onSwap?: (() => void) | null;
}) {
  const { space } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const compact = isCompact(windowWidth, windowHeight);
  const sizes = stripSizes(windowWidth, windowHeight);
  const motion = useContext(StripMotionContext);
  const [stripWidth, setStripWidth] = useState(() => Math.min(windowWidth, V2_MAX_WIDTH));
  const zero = useRef(new Animated.Value(0)).current;
  // The morph plays only towards the same superset's neighbour that is the layer actually drawn beside this one.
  const wayPrev = !!motion && prevCard !== null && motion.leftKey === prevCard.key;
  const wayNext = !!motion && nextCard !== null && motion.rightKey === nextCard.key;
  const u = motion?.u ?? zero;
  const bodyWidth = motion?.width ?? 0;
  const geo = useMemo<Geo>(() => {
    const g = { width: stripWidth, card: sizes.card, tab: sizes.tab, tabWidth: sizes.tabWidth, gap: sizes.gap };
    return { ...g, big: bigWidth(g) };
  }, [stripWidth, sizes.card, sizes.tab, sizes.tabWidth, sizes.gap]);
  const anim = useMemo(() => {
    const ways: MorphWays = { prev: wayPrev, next: wayNext };
    const m = ri(u, morphU(ways));
    return {
      strip: { opacity: ri(u, stripOpacity(ways)), transform: [{ translateX: ri(m, pinX(bodyWidth)) }] },
      pP: Animated.add(m, -1),
      p0: m,
      pN: Animated.add(m, 1),
    };
  }, [u, bodyWidth, wayPrev, wayNext]);
  const bigA11y = {
    testID: 'strip-current',
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: `${tag}, ${name}`,
    accessibilityHint: 'Swipe up or down to change exercise. Double tap for how to do it.',
    accessibilityActions: [
      { name: 'increment', label: 'Next exercise' },
      { name: 'decrement', label: 'Previous exercise' },
      { name: 'activate', label: 'How to' },
    ],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      const a = e.nativeEvent.actionName;
      if (a === 'increment' && nextName !== null) onNext();
      else if (a === 'decrement' && prevName !== null) onPrev();
      else if (a === 'activate') onHowTo();
    },
  };
  const neighbour = (n: StripNeighbour | null, which: 'left' | 'right', shown: SideCard | null, p: Node) => {
    if (!n) return null;
    const faceCard = shown ?? n.card;
    return (
      <MorphCard
        p={p}
        geo={geo}
        leftShown={leftShown}
        sideLeft={which === 'left' ? <SideFace card={faceCard} side="left" /> : null}
        sideRight={which === 'right' ? <SideFace card={faceCard} side="right" /> : null}
        sidePress={shown ? (which === 'left' ? onPrev : onNext) : null}
        sideLabel={`${which === 'left' ? 'Back to' : 'Next:'} ${faceCard.name}, round ${faceCard.round}${faceCard.done ? ', done' : ''}`}
        sideTestID={shown ? (which === 'left' ? 'strip-prev' : 'strip-next') : undefined}
        bigLive={false}
        big={<BigFace live={false} name={n.card.name} number={n.card.number} tag={n.tag} detail={n.detail} sizes={sizes} onHowTo={onHowTo} onMore={onMore} onSwap={onSwap} />}
      />
    );
  };
  return (
    <View style={{ marginTop: compact ? space[2] : space[3] }}>
      <View testID="exercise-strip">
        <Animated.View style={[{ height: sizes.card }, anim.strip]} onLayout={(e) => setStripWidth(e.nativeEvent.layout.width)}>
          {neighbour(prevCard, 'left', left, anim.pP)}
          {neighbour(nextCard, 'right', right, anim.pN)}
          <MorphCard
            p={anim.p0}
            geo={geo}
            leftShown={leftShown}
            sideLeft={wayNext ? <SideFace card={self} side="left" /> : null}
            sideRight={wayPrev ? <SideFace card={self} side="right" /> : null}
            sidePress={null}
            sideLabel=""
            sideTestID={undefined}
            bigLive
            bigA11y={bigA11y}
            big={<BigFace live name={name} number={number} tag={tag} detail={detail} sizes={sizes} onHowTo={onHowTo} onMore={onMore} onSwap={onSwap} />}
          />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tagRow: { flexDirection: 'row', alignItems: 'center', marginTop: -6, marginBottom: -6 },
  flex: { flex: 1 },
  abs: { position: 'absolute' },
  fillAbs: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  cardSlot: { position: 'absolute', top: 0 },
  sideBox: { backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, borderRadius: 14 },
  tabFace: { flex: 1, justifyContent: 'center', overflow: 'hidden' },
  tabTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabTopRight: { justifyContent: 'flex-end' },
  tabName: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  right: { textAlign: 'right' },
  round: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), fontSize: 11 },
  ok: { color: palette.successText, fontFamily: fontFamilyFor('sans', 800) },
  bigBox: { backgroundColor: palette.card, borderWidth: 1.5, borderColor: chipOnEdge },
  bigFace: { flex: 1, minHeight: tapTarget.min, flexDirection: 'row', alignItems: 'center' },
  thumbDot: { position: 'absolute', top: -6, left: -6 },
  tag: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), letterSpacing: 0.4 },
  name: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});
