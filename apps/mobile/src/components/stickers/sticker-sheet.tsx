import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { Button, Toast, useReduceMotion } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { formatEarned, type AlbumItem } from '@/lib/album-logic';
import { shareHref, stickerShareCard } from '@/lib/community-share';
import { useSaveCard } from '@/lib/use-save-card';
import { palette, sheetFill, stickerTheme } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { OffScreen, ShareCard } from './share-card';
import { FitStickerCard } from './sticker-card';
import { zooStickerCard } from '@/lib/sticker-card-logic';
import { Sticker } from './sticker';

const zooCard = (item: AlbumItem) => zooStickerCard(item, formatEarned);

/** The sheet for one sticker: big art, name, fun fact, first earned date, ×N and shiny, plus Save image. */
export function StickerSheet({ item, onClose }: { item: AlbumItem | null; onClose: () => void }) {
  const { text, space, radius } = useTheme();
  const reduceMotion = useReduceMotion();
  const router = useRouter();
  const card = useRef<HostInstance>(null);
  const { saving, save, toast, clearToast } = useSaveCard(card);

  const close = () => {
    clearToast();
    onClose();
  };

  return (
    <Modal visible={item !== null} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
      <Pressable style={styles.scrim} onPress={close} accessibilityLabel="Close" />
      {item ? (
        <View style={[styles.sheet, { padding: space[6], gap: space[3], borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]} testID="sticker-sheet">
          {/* The sheet's grey × top-right (Patterns board), not a "Close" button at the bottom. */}
          {/* Over the sticker art it overlaps the row below; above a card it gets its own row (no corner overlap). */}
          <View style={[styles.closeRow, item.owned ? styles.closeRowOwn : null]}>
            <CloseButton testID="sheet-close" onPress={close} />
          </View>
          {item.owned ? (
            // An earned sticker: the same card as the summary's, as it will be saved.
            <FitStickerCard data={zooCard(item)} maxWidth={320} testID="sheet-card" labelPrefix={item.name} />
          ) : (
            <>
              <View style={styles.center}>
                <Sticker stickerKey={item.key} size={stickerTheme.sheetSize} shiny={item.shiny} />
              </View>
              <Text style={[text('screenTitle'), styles.centerText]} accessibilityRole="header" testID="sheet-name">
                {item.name}
              </Text>
              <Text style={[text('body'), styles.centerText]} testID="sheet-fact">
                {item.fact}
              </Text>
            </>
          )}
          {stickerShareCard(item) ? (
            <Button
              variant="secondary"
              title="Share to community"
              testID="sheet-share"
              onPress={() => {
                const shared = stickerShareCard(item);
                if (!shared) return;
                close();
                router.push(shareHref(shared));
              }}
            />
          ) : null}
          {item.owned ? (
            <>
              <Button variant="secondary" title="Save image" testID="sheet-save" busy={saving} onPress={() => void save()} />
              <Toast message={toast} onHide={clearToast} testID="sheet-save-toast" />
              <OffScreen>
                <ShareCard ref={card} data={zooCard(item)} />
              </OffScreen>
            </>
          ) : null}
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  // zIndex keeps the × above the sticker row it overlaps, so the whole button takes taps.
  closeRow: { alignItems: 'flex-end', marginBottom: -44, zIndex: 1, elevation: 1 },
  closeRowOwn: { marginBottom: 0, marginTop: -8 },
  scrim: { flex: 1, backgroundColor: palette.onBrand, opacity: stickerTheme.scrimOpacity },
  sheet: { backgroundColor: sheetFill },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
});
