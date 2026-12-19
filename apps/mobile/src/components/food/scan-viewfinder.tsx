import { CameraView } from 'expo-camera';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { font } from '@/components/food/food-type';
import { BARCODE_TYPES } from '@/lib/barcode-scan';
import { viewfinder } from '@/theme/theme';

/**
 * The barcode scanner's camera box. The camera picture fills the whole box (absoluteFill): the box centres its
 * children for the frame, and a plain `flex: 1` camera inside a centring box gets no width, so the phone showed only
 * the black box behind it (the camera was on, its picture 0 px wide). The frame and the "Looking it up" scrim sit on top.
 */
export function ScanViewfinder({ torch, looking, onScanned }: { torch: boolean; looking: boolean; onScanned: (r: { data: string }) => void }) {
  return (
    <View style={styles.box} accessible accessibilityLabel="Camera view. Point it at a food barcode.">
      <CameraView
        testID="scan-camera"
        style={styles.preview}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
        onBarcodeScanned={looking ? undefined : onScanned}
      />
      <View style={styles.frame} pointerEvents="none" />
      {looking ? (
        <View style={styles.looking}>
          <ActivityIndicator color={viewfinder.ink} />
          <Text style={[font(700, 15), styles.onCamera]}>Looking it up…</Text>
        </View>
      ) : null}
    </View>
  );
}

export const viewfinderStyles = StyleSheet.create({
  // The viewfinder stays dark in both themes: it shows the camera.
  box: { flex: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: viewfinder.fill, alignItems: 'center', justifyContent: 'center' },
  preview: { ...StyleSheet.absoluteFill },
  frame: { position: 'absolute', width: '78%', height: 120, borderRadius: 16, borderWidth: 3, borderColor: viewfinder.ink },
  looking: { ...StyleSheet.absoluteFill, backgroundColor: viewfinder.scrim, alignItems: 'center', justifyContent: 'center', gap: 8 },
  onCamera: { color: viewfinder.ink },
});
const styles = viewfinderStyles;
