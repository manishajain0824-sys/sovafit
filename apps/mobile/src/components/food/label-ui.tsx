import { CameraView } from 'expo-camera';
import type { RefObject } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ThemeName } from '@caltracker/design-tokens';
import { accentSmall, radius } from '@caltracker/design-tokens';
import { font, foodText } from '@/components/food/food-type';
import { viewfinderStyles } from '@/components/food/scan-viewfinder';
import { MenuIcon } from '@/components/ui/menu-sheet';
import { accentWashImage, iconTileStyle, leftEdgeLine, painterCardStyle } from '@/components/ui/painter-style';
import { fontFamilyFor } from '@/theme/fonts';
import { checkTint, palette, pressedOpacity, viewfinder } from '@/theme/theme';

/** The small "Check" tag beside a box the photo's reading was not sure of. */
export function CheckTag({ testID }: { testID?: string }) {
  return (
    <Text style={styles.check} testID={testID}>
      Check
    </Text>
  );
}

/**
 * How far the label camera's own text grows with the phone's text size: the app's 1.4 cap (tab labels, day strip,
 * badges). Larger and the title and hint push the frame and the photo button off a small phone, and a camera cannot
 * scroll. VoiceOver reads everything as before, and the result cards are not capped (they scroll).
 */
export const LABEL_CAMERA_MAX_SCALE = 1.4;

/**
 * The label camera's box: the camera picture with a tall frame for the nutrition table. It only shows the picture;
 * the photo is taken through `camera` when the person presses the photo button. While the photo is being read the
 * picture is dimmed (more than the barcode scanner's, so the words stay readable).
 */
export function LabelViewfinder({ camera, torch, reading }: { camera: RefObject<CameraView | null>; torch: boolean; reading: boolean }) {
  return (
    <View style={viewfinderStyles.box} accessible accessibilityLabel="Camera view. Fit the whole nutrition table in the frame.">
      <CameraView ref={camera} testID="label-camera" style={viewfinderStyles.preview} facing="back" enableTorch={torch} />
      <View style={styles.frame} pointerEvents="none" />
      {reading ? (
        <View style={[viewfinderStyles.looking, styles.reading]} testID="label-reading">
          <ActivityIndicator color={viewfinder.ink} />
          <Text style={[font(700, 15), viewfinderStyles.onCamera]} maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}>Reading the label…</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The round photo button. Muted while a photo is being read. */
export function PhotoButton({ onPress, busy }: { onPress: () => void; busy: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel="Take the photo"
      accessibilityState={{ disabled: busy, busy }}
      testID="label-shoot"
      style={({ pressed }) => [styles.shutter, busy && styles.shutterBusy, pressed && { opacity: pressedOpacity }]}
    >
      <View style={[styles.shutterDot, busy && styles.shutterDotBusy]} />
    </Pressable>
  );
}

/** The note above a form filled from a photo: accent line on the left, soft gradient. */
export function LabelNote({ body, scheme }: { body: string; scheme: ThemeName }) {
  const a = accentSmall[scheme];
  const line = leftEdgeLine(radius.card - 1, a.lineWidth, a.line);
  return (
    <View style={[painterCardStyle('l1', scheme), styles.note]} testID="custom-label-note">
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: accentWashImage(scheme) }]} />
      <View pointerEvents="none" style={line.clip}>
        <View style={line.line} />
      </View>
      <Text style={font(700, 15)}>Read from your photo. Check it against the pack.</Text>
      <Text style={[font(500, 13), foodText.muted]}>{body}</Text>
    </View>
  );
}

/** "Photograph the label" on top of Create a food: the accent card with the camera in its icon tile. */
export function LabelPhotoCard({ onPress, scheme }: { onPress: () => void; scheme: ThemeName }) {
  const a = accentSmall[scheme];
  const line = leftEdgeLine(radius.card - 1, a.lineWidth, a.line);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Photograph the label. Fills in the numbers. The photo stays on your phone."
      testID="custom-photograph"
      style={({ pressed }) => [painterCardStyle('l1', scheme), styles.photoCard, pressed && { opacity: pressedOpacity }]}
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: accentWashImage(scheme) }]} />
      <View pointerEvents="none" style={line.clip}>
        <View style={line.line} />
      </View>
      <View style={iconTileStyle(scheme)}>
        <MenuIcon name="camera" color={palette.ink} />
      </View>
      <View style={styles.optionText}>
        <Text style={font(700, 15)}>Photograph the label</Text>
        <Text style={[font(500, 13), foodText.muted]}>Fills in the numbers. The photo stays on your phone.</Text>
      </View>
    </Pressable>
  );
}

/** "This is for the prepared food": inside the numbers card, in place of the usual hint line. */
export function PreparedNotice({ scheme }: { scheme: ThemeName }) {
  return (
    <View style={[painterCardStyle('nested', scheme), styles.prepared]} testID="custom-prepared">
      <Text style={font(700, 15)}>This is for the prepared food</Text>
      <Text style={[font(500, 13), foodText.muted]}>When you log it, enter the amount after cooking or mixing, not the dry amount.</Text>
    </View>
  );
}

/** One answer to "Which column is for 100 g?": a radio row with that column's numbers under its name. */
export function ColumnOption({ title, line, selected, onPress, scheme, testID }: { title: string; line?: string; selected: boolean; onPress: () => void; scheme: ThemeName; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={line ? `${title}, ${line}` : title}
      testID={testID}
      style={({ pressed }) => [painterCardStyle('nested', scheme), styles.option, selected && styles.optionOn, pressed && { opacity: pressedOpacity }]}
    >
      <View style={styles.optionText}>
        <Text style={font(700, 16)}>{title}</Text>
        {line ? <Text style={[font(500, 14), foodText.muted]}>{line}</Text> : null}
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>
    </Pressable>
  );
}

const SHUTTER = 76;
const styles = StyleSheet.create({
  // 11 pt / 800 in warm brown on its tint, like the "Changed" tag.
  check: { fontSize: 11, lineHeight: 15, letterSpacing: 0.3, fontFamily: fontFamilyFor('sans', 800), color: palette.warning, backgroundColor: checkTint, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' },
  // Taller than the barcode frame: a whole nutrition table fits.
  frame: { position: 'absolute', width: '90%', height: '72%', borderRadius: 16, borderWidth: 3, borderColor: viewfinder.ink },
  reading: { backgroundColor: viewfinder.readingScrim },
  shutter: { width: SHUTTER, height: SHUTTER, borderRadius: SHUTTER / 2, borderWidth: 3, borderColor: palette.ink, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  shutterBusy: { borderColor: palette.text2 },
  shutterDot: { width: SHUTTER - 16, height: SHUTTER - 16, borderRadius: (SHUTTER - 16) / 2, backgroundColor: palette.primary },
  shutterDotBusy: { backgroundColor: palette.text2, opacity: 0.6 },
  note: { gap: 4, overflow: 'hidden' },
  photoCard: { flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  prepared: { gap: 2 },
  option: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5 },
  optionOn: { borderColor: palette.primary },
  optionText: { flex: 1, gap: 2 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: palette.text2, alignItems: 'center', justifyContent: 'center', minWidth: 24 },
  radioOn: { borderColor: palette.primary, backgroundColor: palette.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.card },
});
