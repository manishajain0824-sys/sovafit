import { StatusBar } from 'expo-status-bar';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Modal } from '@/components/ui/app-modal';
import { useReduceMotion } from '@/components/ui';
import { enlargedArtSize, type StickerCardData } from '@/lib/sticker-card-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { stickerCardColors as C } from '@/theme/theme';
import { InfoParts } from './feed-sticker-card';
import { RimmedArt } from './sticker-card';

const SANS_800 = fontFamilyFor('sans', 800);
const SANS_500 = fontFamilyFor('sans', 500);

/** Full-screen dark ground, the same in Light and Dark (approved option B, 24 Dec 2026). */
const GROUND = C.ink;
/** The close button's grey and its size (44 pt hit area). */
const CLOSE_FILL = C.pill;
const CLOSE = 44;

/**
 * "Tap a sticker to see it bigger": the animal with its rim (gold or cream, as on the card), about 330 pt on a 390 pt
 * phone, then its name in capitals and the info sentence. A tap anywhere or the x closes it; Android back too. It
 * fades like the photo viewer (no fade with Reduce Motion). No logo, no Save or Share.
 */
export function StickerViewer({ data, visible, onClose }: { data: StickerCardData | null; visible: boolean; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const size = enlargedArtSize(width, height);
  return (
    <Modal visible={visible && !!data} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      {/* The clock and icons are white on the dark ground in Light mode too; closing puts the app's own back. */}
      {visible && data ? <StatusBar style="light" /> : null}
      <View style={styles.ground} accessibilityViewIsModal testID="sticker-viewer">
        {/* VoiceOver closes with the x; this is only the tap area. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} testID="sticker-viewer-scrim" />
        {data ? (
          <View style={[styles.centre, { paddingTop: insets.top + CLOSE, paddingBottom: insets.bottom + 16 }]} pointerEvents="none">
            <RimmedArt stickerKey={data.stickerKey} size={size} gold={data.gold} />
            <View style={styles.words} accessible accessibilityLabel={`${data.title}. ${data.info.map((p) => p.text).join('')}`}>
              <Text maxFontSizeMultiplier={1.3} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.name} testID="sticker-viewer-name">
                {data.title}
              </Text>
              <Text maxFontSizeMultiplier={1.3} style={styles.info} testID="sticker-viewer-info">
                <InfoParts parts={data.info} />
              </Text>
            </View>
          </View>
        ) : null}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          testID="sticker-viewer-close"
          hitSlop={4}
          style={[styles.close, { top: insets.top + 8 }]}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth={2.6} strokeLinecap="round" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M5 5l14 14M19 5L5 19" />
          </Svg>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: GROUND },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  words: { alignItems: 'center', marginTop: 20, alignSelf: 'stretch' },
  name: { color: C.text, fontFamily: SANS_800, fontSize: 20, lineHeight: 25, letterSpacing: 1, textTransform: 'uppercase', textAlign: 'center' },
  info: { color: C.textSoft, fontFamily: SANS_500, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 4 },
  close: { position: 'absolute', right: 16, width: CLOSE, height: CLOSE, borderRadius: CLOSE / 2, backgroundColor: CLOSE_FILL, alignItems: 'center', justifyContent: 'center' },
});
