import { cardLinesShown } from '@/lib/community-share';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, type ColorValue, Linking, Pressable, findNodeHandle, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import Svg, { Path } from 'react-native-svg';
import { cardText, photoDisplaySize, shareSummaryView, splitLinks, summaryOnly, type CommunityCard, type Units } from '@caltracker/shared';
import { CompareCard, ExerciseList, StatsStrip, SummaryHeroCard } from '@/components/log/summary-cards';
import { FeedStickerCard } from '@/components/stickers/feed-sticker-card';
import { StickerViewer } from '@/components/stickers/sticker-viewer';
import { SharpPhoto } from '@/components/photo/sharp-photo';
import { Button, Card } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { Sticker } from '@/components/stickers/sticker';
import { signedUrls } from '@/lib/community-api';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { infoSheetNext } from '@/lib/photo-carousel';
import { galleryPlan, listWasCut, seeAllExercises } from '@/lib/post-gallery';
import { cardInfoSheet, feedStickerCard } from '@/lib/sticker-card-logic';
import { loadSaved, remember, signedNow } from '@/lib/signed-url-cache';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, stickerCardColors } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { PostGallery, type GalleryPage } from './post-gallery';
import { RecipeFeedCard } from './recipe-feed-card';

const CARD_STICKER_SIZE = 96;

/**
 * Short-lived signed links for private files, renewed before they run out and when the app returns. Build 18: one
 * link per storage path is kept for its lifetime across screens and launches (signed-url-cache.ts), so the iOS image
 * cache, which is keyed by URL, is reused instead of downloading every photo again.
 */
export function useSignedUrls(bucket: string, paths: string[]): Record<string, string> {
  const key = paths.join('|');
  const [signed, setSigned] = useState<Record<string, string>>(() => signedNow(bucket, paths).hits);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setTick((t) => t + 1));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const wanted = key ? key.split('|') : [];
    let alive = true;
    const merge = (urls: Record<string, string>) =>
      setSigned((prev) => (Object.entries(urls).every(([p, u]) => prev[p] === u) ? prev : { ...prev, ...urls }));
    void (async () => {
      await loadSaved();
      if (!alive) return;
      const { hits, stale } = signedNow(bucket, wanted);
      merge(hits);
      if (stale.length === 0) return;
      const urls = await signedUrls(bucket, stale).catch((): Record<string, string> => ({}));
      remember(bucket, urls);
      if (alive) merge(urls);
    })();
    return () => {
      alive = false;
    };
  }, [bucket, key, tick]);
  return signed;
}

/** Post or comment text; http(s) links open in the browser. */
export function LinkedText({ text, testID }: { text: string; testID?: string }) {
  const { text: t } = useTheme();
  return (
    <Text style={t('body')} testID={testID} selectable>
      {splitLinks(text).map((s, i) =>
        s.kind === 'link' ? (
          <Text
            key={i}
            style={styles.link}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(s.href)}
          >
            {s.text}
          </Text>
        ) : (
          <Text key={i}>{s.text}</Text>
        ),
      )}
    </Text>
  );
}

/**
 * A shared sticker / workout / PR card, in the reader's own units: the sentence about the poster is the headline
 * ("Vera lifted 1,540 lb — about as much as 1 cow 🐄"), alone: a workout card shows only the sticker and it.
 * The sticker, when there is one, sits large on the left. A sticker post, or a workout post with a sticker,
 * is the sticker card, feed size (FeedStickerCard), unless it was posted before the card carried the numbers it needs: then this older card.
 */
export function CardView({ card, units, authorName, bare, enlarge = true }: { card: CommunityCard; units: Units; authorName: string; bare?: boolean; enlarge?: boolean }) {
  const top = <CardTop card={card} units={units} authorName={authorName} bare={bare} enlarge={enlarge} />;
  // A workout card whose award carried the Workout Summary: the post looks like the summary the author saw (below the
  // sticker or the older card, which keep the workout's name and date). Cards posted before have none.
  if (card.kind !== 'workout' || !card.summary) return top;
  // Summary ticked without the sticker: the summary alone.
  if (summaryOnly(card)) return <SharedSummary card={card} units={units} />;
  return (
    <View style={{ gap: 12 }}>
      {top}
      <SharedSummary card={card} units={units} />
    </View>
  );
}

/** The sticker card, or the older card for a post that cannot draw one: the card without its Workout Summary. */
function CardTop({ card, units, authorName, bare, enlarge = true }: { card: CommunityCard; units: Units; authorName: string; bare?: boolean | undefined; enlarge?: boolean }) {
  const sticker = feedStickerCard(card, units, authorName);
  return sticker ? <StickerWithInfo data={sticker} bare={bare} enlarge={enlarge} /> : <OlderCardView card={card} units={units} authorName={authorName} bare={bare} />;
}

type WorkoutCard = Extract<CommunityCard, { kind: 'workout' }>;
type Img = { id: string; path: string; thumbPath: string; width: number; height: number };

/**
 * A shared workout in the feed and on its own page: the sticker card, the Workout Summary, then each photo, one swipe
 * each (approved drawing v6 + v7). In the feed the exercises are a row that opens the post; on the post's own page
 * (no `onOpenPost`) the full list is under the dots instead.
 */
export function WorkoutGallery({ card, images, units, authorName, width, maxPhotoHeight, bleed, photoUrls, onOpenPhoto, onOpenPost }: {
  card: WorkoutCard;
  images: Img[];
  units: Units;
  authorName: string;
  width: number;
  maxPhotoHeight: number;
  bleed: number;
  photoUrls: Record<string, string>;
  onOpenPhoto: (img: Img) => void;
  onOpenPost?: (() => void) | undefined;
}) {
  const { space, radius } = useTheme();
  // The feed passes new callbacks on every render; the pages must not be drawn again for that (a swipe stays smooth).
  const calls = useRef({ onOpenPhoto, onOpenPost });
  useEffect(() => {
    calls.current = { onOpenPhoto, onOpenPost };
  });
  const inFeed = !!onOpenPost;
  const view = useMemo(() => (card.summary ? shareSummaryView(card.summary, card.summaryExercises ?? null, units) : null), [card, units]);
  const plan = useMemo(() => galleryPlan(card, view, images.length, inFeed), [card, view, images.length, inFeed]);
  const pages = useMemo(() => {
    const open = inFeed ? () => calls.current.onOpenPost?.() : undefined;
    return plan.pages.flatMap((p): GalleryPage[] => {
      if (p.kind === 'card') return [{ key: 'card', node: <CardTop card={card} units={units} authorName={authorName} />, onPress: open }];
      if (p.kind === 'summary') {
        if (!view) return [];
        return [{ key: 'summary', onPress: open, node: <SummaryCards view={view}>{plan.seeAll && open ? <SeeAllRow label={seeAllExercises(view.rows.length, listWasCut(view.rows.length, card.summary))} onPress={open} /> : null}</SummaryCards> }];
      }
      const img = images[p.photo];
      return [
        {
          key: img.id,
          photoLabel: `Photo ${p.photo + 1} of ${images.length}. Opens full size.`,
          onPress: () => calls.current.onOpenPhoto(img),
          node: (
            <SharpPhoto
              full={photoUrls[img.path]}
              thumb={photoUrls[img.thumbPath]}
              fullKey={img.path}
              thumbKey={img.thumbPath}
              size={photoDisplaySize(img, { maxWidth: width, maxHeight: maxPhotoHeight })}
              radius={radius.input}
              style={styles.photo}
              testID={`post-photo-${p.photo}-image`}
            />
          ),
        },
      ];
    });
  }, [plan, card, units, authorName, view, images, photoUrls, width, maxPhotoHeight, radius.input, inFeed]);
  return (
    <View style={{ gap: space[2.5] }}>
      <PostGallery pages={pages} width={width} bleed={bleed} label={images.length > 0 ? 'Shared workout and photos' : 'Shared workout'} />
      {plan.list && view ? <ExerciseList rows={view.rows} inPost /> : null}
    </View>
  );
}

/** "See all 8 exercises" ("See exercises" for a cut list) under Total load: opens the post, where the full list is. */
function SeeAllRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}. Exercise progress`}
      accessibilityHint="Opens the post"
      testID="post-see-all-exercises"
      style={({ pressed }) => pressed && { opacity: pressedOpacity }}
    >
      <Card variant="l1" style={styles.seeAll}>
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
          <Path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
        </Svg>
        <View style={styles.cardText}>
          <Text style={styles.seeAllTitle}>{label}</Text>
          <Text style={styles.seeAllSmall}>Exercise progress</Text>
        </View>
        <ChevronIcon size={18} color={palette.text2} />
      </Card>
    </Pressable>
  );
}

function SharedSummary({ card, units }: { card: Extract<CommunityCard, { kind: 'workout' }>; units: Units }) {
  const view = useMemo(() => (card.summary ? shareSummaryView(card.summary, card.summaryExercises ?? null, units) : null), [card, units]);
  if (!view) return null;
  return <SummaryCards view={view}>{view.rows.length > 0 ? <ExerciseList rows={view.rows} /> : null}</SummaryCards>;
}

/** Today's Workout Summary cards; what follows Total load is the caller's (the list, or the row that opens it). */
function SummaryCards({ view, children }: { view: ReturnType<typeof shareSummaryView>; children?: ReactNode }) {
  return (
    <View style={{ gap: 12 }} testID="community-card-summary">
      {view.hero ? <SummaryHeroCard hero={view.hero} /> : null}
      {view.stats ? <StatsStrip stats={view.stats} /> : null}
      {view.compare ? <CompareCard card={view.compare} /> : null}
      {children}
    </View>
  );
}

/** The colour a card is drawn on, so a gallery page can be filled with it edge to edge. */
export function cardFill(card: CommunityCard, units: Units, authorName: string): ColorValue {
  return feedStickerCard(card, units, authorName) ? stickerCardColors.card : palette.brand;
}

/** The feed sticker card whose "i" opens a small sheet explaining the card (title and info line). In a posted card a tap on the sticker shows it full size. */
function StickerWithInfo({ data, bare, enlarge }: { data: NonNullable<ReturnType<typeof feedStickerCard>>; bare?: boolean; enlarge: boolean }) {
  const { text, space, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(false);
  const picture = useRef<ComponentRef<typeof Pressable>>(null);
  const info = cardInfoSheet(data);
  const closeBig = () => {
    setBig(false);
    // VoiceOver focus goes back to the sticker once the full-screen view has gone.
    setTimeout(() => {
      const node = findNodeHandle(picture.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 400);
  };
  return (
    <>
      <FeedStickerCard ref={picture} data={data} bare={bare} onInfo={() => setOpen((o) => infoSheetNext(o, 'open'))} onEnlarge={enlarge ? () => setBig(true) : undefined} />
      <StickerViewer data={data} visible={big} onClose={closeBig} />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen((o) => infoSheetNext(o, 'dismiss'))}>
        <Pressable style={styles.scrim} onPress={() => setOpen((o) => infoSheetNext(o, 'dismiss'))} accessibilityRole="button" accessibilityLabel="Close" testID="card-info-scrim">
          <View
            style={{ backgroundColor: palette.card, borderRadius: radius.card, padding: space[6], gap: space[2], marginHorizontal: space[6] }}
            accessibilityViewIsModal
            testID="card-info-sheet"
          >
            <Text style={[text('sectionHeading'), { color: palette.ink }]} accessibilityRole="header">
              {info.title}
            </Text>
            <Text style={[text('body'), { color: palette.ink }]}>{info.body}</Text>
            <Button variant="secondary" title="Close" testID="card-info-close" onPress={() => setOpen((o) => infoSheetNext(o, 'dismiss'))} />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

function OlderCardView({ card, units, authorName, bare }: { card: CommunityCard; units: Units; authorName: string; bare?: boolean }) {
  const { text, space, radius } = useTheme();
  const sharing = useCommunityRecipes();
  if (card.kind === 'recipe' && sharing) return <RecipeFeedCard card={card} units={units} authorName={authorName} />;
  const c = cardText(card, units, authorName);
  return (
    <View style={[styles.card, bare ? styles.bareCard : { borderRadius: radius.card }, { padding: space[4], gap: space[3] }]} testID="community-card">
      {c.stickerKey ? (
        <View style={styles.sticker}>
          <Sticker stickerKey={c.stickerKey} size={CARD_STICKER_SIZE} shiny={c.shiny} variant="sm" />
        </View>
      ) : null}
      <View style={[styles.cardText, { gap: space[1] }]}>
        {c.badge ? <Text style={[text('caption'), styles.ink]}>{c.badge}</Text> : null}
        <Text style={[text('sectionHeading'), styles.ink]} testID="community-card-headline">
          {c.title}
        </Text>
        {cardLinesShown(card, c).map((l, i) => (
          <Text key={`${i}-${l}`} style={[text('caption'), styles.ink]}>
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'center', backgroundColor: palette.scrim },
  link: { textDecorationLine: 'underline', color: palette.ink },
  bareCard: { backgroundColor: 'transparent', borderWidth: 0 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.brand, borderWidth: 2, borderColor: palette.line },
  sticker: { flexShrink: 0, transform: [{ rotate: '-4deg' }] },
  cardText: { flex: 1 },
  photo: { alignSelf: 'center' },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 6, paddingHorizontal: 14 },
  seeAllTitle: { fontFamily: fontFamilyFor('sans', 700), fontSize: 14, lineHeight: 18, color: palette.text },
  seeAllSmall: { fontFamily: fontFamilyFor('sans', 500), fontSize: 12, lineHeight: 15, color: palette.text2 },
  // Dark text on copper in both themes (RB4 fix A: #171717 on #B8734F, 4.78 : 1; ivory was 3.13 : 1 in dark).
  ink: { color: palette.onBrand },
});
