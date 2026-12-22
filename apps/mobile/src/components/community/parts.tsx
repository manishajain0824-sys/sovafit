import { cardLinesShown } from '@/lib/community-share';
import { useEffect, useMemo, useState } from 'react';
import { AppState, type ColorValue, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { cardText, shareSummaryView, splitLinks, summaryOnly, type CommunityCard, type Units } from '@caltracker/shared';
import { CompareCard, ExerciseList, StatsStrip, SummaryHeroCard } from '@/components/log/summary-cards';
import { FeedStickerCard } from '@/components/stickers/feed-sticker-card';
import { Button } from '@/components/ui';
import { Sticker } from '@/components/stickers/sticker';
import { signedUrls } from '@/lib/community-api';
import { infoSheetNext } from '@/lib/photo-carousel';
import { cardInfoSheet, feedStickerCard } from '@/lib/sticker-card-logic';
import { loadSaved, remember, signedNow } from '@/lib/signed-url-cache';
import { palette, stickerCardColors } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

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
export function CardView({ card, units, authorName, bare }: { card: CommunityCard; units: Units; authorName: string; bare?: boolean }) {
  const sticker = feedStickerCard(card, units, authorName);
  const top = sticker ? <StickerWithInfo data={sticker} bare={bare} /> : <OlderCardView card={card} units={units} authorName={authorName} bare={bare} />;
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

function SharedSummary({ card, units }: { card: Extract<CommunityCard, { kind: 'workout' }>; units: Units }) {
  const view = useMemo(() => (card.summary ? shareSummaryView(card.summary, card.summaryExercises ?? null, units) : null), [card, units]);
  if (!view) return null;
  return (
    <View style={{ gap: 12 }} testID="community-card-summary">
      {view.hero ? <SummaryHeroCard hero={view.hero} /> : null}
      {view.stats ? <StatsStrip stats={view.stats} /> : null}
      {view.compare ? <CompareCard card={view.compare} /> : null}
      {view.rows.length > 0 ? <ExerciseList rows={view.rows} /> : null}
    </View>
  );
}

/** The colour a card is drawn on, so a gallery page can be filled with it edge to edge. */
export function cardFill(card: CommunityCard, units: Units, authorName: string): ColorValue {
  return feedStickerCard(card, units, authorName) ? stickerCardColors.card : palette.brand;
}

/** The feed sticker card whose "i" opens a small sheet explaining the card (title and info line). */
function StickerWithInfo({ data, bare }: { data: NonNullable<ReturnType<typeof feedStickerCard>>; bare?: boolean }) {
  const { text, space, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const info = cardInfoSheet(data);
  return (
    <>
      <FeedStickerCard data={data} bare={bare} onInfo={() => setOpen((o) => infoSheetNext(o, 'open'))} />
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
  // Dark text on copper in both themes (RB4 fix A: #171717 on #B8734F, 4.78 : 1; ivory was 3.13 : 1 in dark).
  ink: { color: palette.onBrand },
});
