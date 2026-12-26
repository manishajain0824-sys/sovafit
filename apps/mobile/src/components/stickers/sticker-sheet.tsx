import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { StyleSheet, Text, View, type HostInstance } from 'react-native';
import { Button, Toast } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { CloseButton } from '@/components/ui/nav-buttons';
import { formatEarned, type AlbumItem } from '@/lib/album-logic';
import { shareHref, stickerShareCard } from '@/lib/community-share';
import { useSaveCard } from '@/lib/use-save-card';
import { sheetFill, stickerTheme } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { SaveImageButton } from './save-image-button';
import { OffScreen, ShareCard } from './share-card';
import { FitStickerCard } from './sticker-card';
import { zooStickerCard } from '@/lib/sticker-card-logic';
import { Sticker } from './sticker';

const zooCard = (item: AlbumItem) => zooStickerCard(item, formatEarned);

/** The sheet for one sticker: big art, name, fun fact, first earned date, ×N and shiny, plus Save image. */
export function StickerSheet({ item, onClose }: { item: AlbumItem | null; onClose: () => void }) {
  const { text, space, radius } = useTheme();
  const router = useRouter();
  const card = useRef<HostInstance>(null);
  const { saving, save, toast, clearToast } = useSaveCard(card);

  // Share opens a new screen only once the sheet has gone: one pushed while it closes could be dismissed with it.
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };

  const close = () => {
    clearToast();
    onClose();
  };

  return (
    <BottomSheet
      visible={item !== null}
      onClose={close}
      onDismiss={runPending}
      sheetTestID="sticker-sheet"
      bottomPad={{ min: space[6], extra: space[2] }}
      sheetStyle={[styles.sheet, { paddingHorizontal: space[6], paddingTop: space[6], gap: space[3], borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}
    >
      {item ? (
        <>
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
                pending.current = () => router.push(shareHref(shared));
                close();
              }}
            />
          ) : null}
          {item.owned ? (
            <>
              <SaveImageButton testID="sheet-save" saving={saving} onSave={() => void save()} />
              <Toast message={toast} onHide={clearToast} testID="sheet-save-toast" />
              <OffScreen>
                <ShareCard ref={card} data={zooCard(item)} />
              </OffScreen>
            </>
          ) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  // zIndex keeps the × above the sticker row it overlaps, so the whole button takes taps.
  closeRow: { alignItems: 'flex-end', marginBottom: -44, zIndex: 1, elevation: 1 },
  closeRowOwn: { marginBottom: 0, marginTop: -8 },
  sheet: { backgroundColor: sheetFill },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
});
