import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AlbumItem } from '@/lib/album-logic';
import { dinoTag, legendGold, onDinoTag, onLegendGold, palette, pressedOpacity, tierTagText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Sticker } from './sticker';

const ART = 84;

/**
 * A grid of stickers. Owned ones are tappable and carry a ×N badge (and ✦ with the foil when shiny); locked ones are
 * silhouettes, with their requirement under them when they have one. `hidden` stickers (surprise drops) show "???".
 */
export function AlbumGrid({
  items,
  onOpen,
  hideLocked = false,
}: {
  items: AlbumItem[];
  onOpen: (key: string) => void;
  /** Locked stickers show "???" instead of a silhouette and a name (the surprise drops). */
  hideLocked?: boolean;
}) {
  const { text, space, radius } = useTheme();
  return (
    <View style={[styles.grid, { gap: space[3] }]}>
      {items.map((it) => (
        <Pressable
          key={it.key}
          testID={it.owned ? `sticker-${it.key}` : `locked-${hideLocked ? 'drop' : it.key}`}
          disabled={!it.owned}
          accessibilityRole={it.owned ? 'button' : undefined}
          accessibilityLabel={
            it.owned
              ? `${it.name}${it.tag === 'legend' ? ', Legend' : it.tag === 'dino' ? ', dinosaur' : ''}${it.shiny ? ', shiny' : ''}, ${it.count} collected`
              : hideLocked
                ? 'Surprise drop, not found yet'
                : `${it.name}, locked${it.requirement ? `, needs ${it.requirement}` : ''}`
          }
          onPress={() => onOpen(it.key)}
          style={({ pressed }) => [styles.cell, { gap: space[1], opacity: pressed ? pressedOpacity : 1 }]}
        >
          <View style={styles.art}>
            {it.owned && it.tag === 'legend' ? <View style={[styles.ring, { borderColor: legendGold }]} testID={`legend-ring-${it.key}`} /> : null}
            {it.owned ? (
              <Sticker stickerKey={it.key} size={ART} shiny={it.shiny} variant="sm" />
            ) : hideLocked ? (
              <View style={[styles.mystery, { borderRadius: radius.card }]}>
                <Text style={text('sectionHeading')}>???</Text>
              </View>
            ) : (
              <Sticker stickerKey={it.key} size={ART} variant="locked" />
            )}
            {it.owned && it.badge ? (
              <View style={[styles.badge, { borderRadius: radius.pill, paddingHorizontal: space[1] }]}>
                <Text style={[text('caption'), styles.badgeText]}>
                  {it.shiny ? '✦ ' : ''}
                  {it.badge}
                </Text>
              </View>
            ) : null}
            {it.owned && it.tag ? (
              <View
                style={[styles.tag, { borderRadius: radius.pill, paddingHorizontal: space[1], backgroundColor: it.tag === 'legend' ? legendGold : dinoTag }]}
                testID={`tag-${it.key}`}
              >
                <Text style={[text('caption'), styles.tagText, { color: it.tag === 'legend' ? onLegendGold : onDinoTag }]}>
                  {it.tag === 'legend' ? 'LEGEND' : 'DINOSAUR'}
                </Text>
              </View>
            ) : null}
          </View>
          {it.owned ? (
            <Text style={[text('caption'), styles.label]} numberOfLines={1}>
              {it.name}
            </Text>
          ) : it.requirement ? (
            <Text style={[text('caption'), styles.label]}>{it.requirement}</Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '30%', flexGrow: 1, alignItems: 'center' },
  art: { width: ART * 1.35, height: ART * 1.1, alignItems: 'center', justifyContent: 'center' },
  mystery: { width: ART, height: ART, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 0, bottom: 0, backgroundColor: palette.ink },
  badgeText: { color: palette.bg },
  ring: { position: 'absolute', width: ART + 8, height: ART + 8, borderRadius: (ART + 8) / 2, borderWidth: 3 },
  tag: { position: 'absolute', bottom: 0, left: 0 },
  tagText: tierTagText,
  label: { textAlign: 'center' },
});
