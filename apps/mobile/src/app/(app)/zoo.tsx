import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { AlbumGrid } from '@/components/stickers/album-grid';
import { Journey } from '@/components/stickers/journey';
import { StickerSheet } from '@/components/stickers/sticker-sheet';
import { SectionHeader } from '@/components/progress/parts';
import { Card, Screen } from '@/components/ui';
import { updatingChipStyle } from '@/components/ui/painter-body';
import { ladderText, sectionLabelSpacing } from '@/components/ui/painter-style';
import { weekKey } from '@caltracker/shared';
import { albumModel, type AlbumData, type AlbumItem } from '@/lib/album-logic';
import { deviceTimeZone } from '@/lib/awards';
import { useNewStickers, useStickerSet2 } from '@/lib/use-new-stickers';
import { useProgressFacts } from '@/lib/use-progress-facts';
import { usePullRefresh } from '@/lib/use-progress-data';
import { useUnits } from '@/lib/use-units';
import { useTheme } from '@/theme/use-theme';

/**
 * The zoo book: one scrolling album (streak journey, animals, dinosaurs, rare finds, Legends, surprise drops). Its own screen (not a tab
 * since the Food tab), opened from Progress and Today through zooHref(). The book and streak are the same saved copy
 * and shared progressFacts as Today and Progress, so the numbers always agree.
 */
export default function ZooScreen() {
  const { text, space, scheme } = useTheme();
  const chip = updatingChipStyle(scheme);
  const label = [ladderText('sectionLabel', scheme), sectionLabelSpacing];
  const units = useUnits();
  const newStickers = useNewStickers();
  const set2 = useStickerSet2();
  const pull = usePullRefresh();
  // The same saved book and streak as Today and Progress (shared progressFacts).
  const { facts, album } = useProgressFacts(pull.refreshKey);
  const [open, setOpen] = useState<string | null>(null);
  const data: AlbumData | null = album.data ?? (album.status === 'offline' ? { awards: [], stats: null } : null);

  // The streak as it stands this week on the phone's calendar.
  const model = useMemo(
    () =>
      albumModel(data?.awards ?? [], data?.stats ?? null, units ?? 'lb', weekKey(new Date().toISOString(), deviceTimeZone()), facts.streak?.current, newStickers, set2),
    [data, units, facts.streak, newStickers, set2],
  );
  const all = useMemo(
    () =>
      new Map<string, AlbumItem>(
        [
          ...model.animals.items,
          ...(model.dinos?.items ?? []),
          ...model.rare.items,
          ...(model.legends?.items ?? []),
          ...(model.moments?.items ?? []),
          ...model.drops,
          ...model.journey.collected,
        ].map((i) => [i.key, i]),
      ),
    [model],
  );
  const opened = open ? (all.get(open) ?? null) : null;

  return (
    <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh}>
      <SectionHeader title="Zoo book" backTestID="zoo-back" backLabel="Back" offline={album.status === 'offline'} />
      {facts.updating ? (
        <View style={{ gap: space[2] }} testID="zoo-updating" accessible accessibilityLabel="Updating. Your latest workout is still syncing." accessibilityLiveRegion="polite">
          <View style={chip.box}>
            <Text style={chip.text}>Updating…</Text>
          </View>
          <Text style={text('body')}>Your latest workout is still syncing.</Text>
        </View>
      ) : null}

      <Journey journey={model.journey} onOpen={setOpen} />

      <View style={{ gap: space[3] }}>
        <Text style={label} accessibilityRole="header" testID="zoo-animals-title">
          Animals
        </Text>
        <Text style={text('caption')} testID="zoo-animals-count">
          {model.animals.title}
        </Text>
        <Card variant="l1">
          <AlbumGrid items={model.animals.items} onOpen={setOpen} />
        </Card>
      </View>

      {model.dinos ? (
        <View style={{ gap: space[3] }}>
          <Text style={label} accessibilityRole="header" testID="zoo-dinos-title">
            Dinosaurs
          </Text>
          <Text style={text('caption')} testID="zoo-dinos-count">
            {model.dinos.title}
          </Text>
          <Card variant="l1">
            <AlbumGrid items={model.dinos.items} onOpen={setOpen} />
          </Card>
        </View>
      ) : null}

      <View style={{ gap: space[3] }}>
        <Text style={label} accessibilityRole="header">
          Rare finds
        </Text>
        <Text style={text('caption')} testID="zoo-rare-count">
          {model.rare.title}
        </Text>
        <Card variant="l1">
          <AlbumGrid items={model.rare.items} onOpen={setOpen} />
        </Card>
      </View>

      {model.legends ? (
        <View style={{ gap: space[3] }}>
          <Text style={label} accessibilityRole="header" testID="zoo-legends-title">
            Legends
          </Text>
          <Text style={text('caption')} testID="zoo-legends-count">
            {model.legends.title}
          </Text>
          <Card variant="l1">
            <AlbumGrid items={model.legends.items} onOpen={setOpen} />
          </Card>
        </View>
      ) : null}

      {model.moments ? (
        <View style={{ gap: space[3] }}>
          <Text style={label} accessibilityRole="header" testID="zoo-moments-title">
            Moments
          </Text>
          <Text style={text('caption')} testID="zoo-moments-count">
            {model.moments.title}
          </Text>
          <Card variant="l1">
            <AlbumGrid items={model.moments.items} onOpen={setOpen} />
          </Card>
        </View>
      ) : null}

      <View style={{ gap: space[3] }}>
        <Text style={label} accessibilityRole="header">
          Surprise drops
        </Text>
        <Card variant="l1">
          <AlbumGrid items={model.drops} onOpen={setOpen} hideLocked />
        </Card>
      </View>

      <StickerSheet item={opened} onClose={() => setOpen(null)} />
    </Screen>
  );
}
