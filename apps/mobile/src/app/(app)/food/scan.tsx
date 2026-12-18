import { CameraView, PermissionStatus, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { barcodeLookupChain, foodErrorMessage, type LoggableFood } from '@caltracker/shared';
import { FoodSkeleton } from '@/components/food/food-ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { shadow } from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from '@/components/food/food-type';
import { Button, ErrorText, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { BARCODE_TYPES, resolveScan, type ScanResult } from '@/lib/barcode-scan';
import { FoodCallError, lookupBarcode, lookupWorkspaceBarcode } from '@/lib/food-items-api';
import { setPickedFood } from '@/lib/food-pick';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity, viewfinder } from '@/theme/theme';

type Phase = { kind: 'scanning' } | { kind: 'looking' } | { kind: 'not_found'; code: string } | { kind: 'invalid' } | { kind: 'error'; text: string };

/**
 * Scan a barcode to log a food. The camera asks for permission only when this screen opens (the person tapped Scan);
 * the picture never leaves the phone, only the digits go to the existing food lookup. Lookup order: a food someone in
 * this workspace saved for the barcode (one database read), then Open Food Facts (only on a workspace miss). A hit opens
 * the food detail (serving picker, then add as usual); a miss offers Create a food with the digits kept, and the saved
 * food is found by the next scan.
 */
export default function ScanFoodScreen() {
  const { scheme } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ day?: string }>();
  const { session, workspace } = useSession();
  const workspaceId = workspace?.workspaceId ?? null;
  const me = session?.user.id ?? null;
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning' });
  const [torch, setTorch] = useState(false);
  // The camera reports the same code many times a second: only the first one is looked up.
  const busy = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && permission.status === PermissionStatus.UNDETERMINED) void requestPermission();
  }, [permission, requestPermission]);

  const onScanned = useCallback(
    async ({ data }: { data: string }) => {
      if (busy.current) return;
      busy.current = true;
      setPhase({ kind: 'looking' });
      setTorch(false);
      try {
        const lookup = barcodeLookupChain<LoggableFood>((code) => (workspaceId ? lookupWorkspaceBarcode(workspaceId, me, code) : Promise.resolve(null)), lookupBarcode);
        const r: ScanResult<LoggableFood> = await resolveScan(data, lookup);
        if (r.kind === 'found') {
          setPickedFood(r.food);
          router.replace({ pathname: '/food/detail', params: params.day ? { day: params.day } : {} });
          return;
        }
        setPhase(r.kind === 'not_found' ? { kind: 'not_found', code: r.code } : { kind: 'invalid' });
      } catch (e) {
        setPhase({ kind: 'error', text: foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline) });
      }
    },
    [router, params.day, workspaceId, me],
  );

  const again = () => {
    busy.current = false;
    setPhase({ kind: 'scanning' });
  };

  const panelCard = painterCardStyle('l1', scheme);
  const header = (
    <View style={styles.head}>
      <Text style={[foodText.title, styles.flex]} accessibilityRole="header">
        Scan a barcode
      </Text>
      <CloseButton testID="scan-close" onPress={() => router.back()} />
    </View>
  );
  const byName = <TextButton title="Search by name" testID="scan-by-name" onPress={() => router.back()} />;

  let body;
  if (!permission) {
    body = <FoodSkeleton rows={3} />;
  } else if (!permission.granted) {
    const canAsk = permission.canAskAgain;
    body = (
      <View style={[styles.panel, panelCard]} testID="scan-denied">
        <Text style={font(800, 18)} accessibilityRole="header">
          {canAsk ? 'Allow the camera to scan' : 'Camera access is off'}
        </Text>
        <Text style={[font(500, 15), foodText.muted]}>
          {canAsk ? 'Sovafit uses the camera on your phone to read a barcode. The picture is not saved or sent anywhere.' : 'Turn on Camera for Sovafit in Settings to scan barcodes. You can also search by name.'}
        </Text>
        {canAsk ? <Button title="Allow camera" testID="scan-allow" onPress={() => void requestPermission()} /> : <Button title="Open Settings" testID="scan-open-settings" onPress={() => void Linking.openSettings()} />}
        {byName}
      </View>
    );
  } else if (phase.kind === 'not_found') {
    body = (
      <View style={[styles.panel, panelCard]} testID="scan-not-found">
        <Text style={font(800, 18)} accessibilityRole="header">
          Not found
        </Text>
        <Text style={[font(500, 15), foodText.muted]}>We don't have barcode {phase.code} yet. Add it as your own food and the next scan will find it.</Text>
        <Button title="Create a food" testID="scan-create" onPress={() => router.replace({ pathname: '/food/custom', params: { barcode: phase.code } })} />
        <Button title="Scan again" variant="secondary" testID="scan-again" onPress={again} />
        {byName}
      </View>
    );
  } else if (phase.kind === 'invalid' || phase.kind === 'error') {
    body = (
      <View style={[styles.panel, panelCard]} testID="scan-problem">
        <ErrorText code="food_search_failed">{phase.kind === 'invalid' ? "That doesn't look like a food barcode. Try another one." : phase.text}</ErrorText>
        <Button title="Scan again" testID="scan-again" onPress={again} />
        {byName}
      </View>
    );
  } else {
    body = (
      <>
        <View style={styles.camera} accessible accessibilityLabel="Camera view. Point it at a food barcode.">
          <CameraView
            style={styles.fill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
            onBarcodeScanned={phase.kind === 'looking' ? undefined : (r) => void onScanned(r)}
          />
          <View style={styles.frame} pointerEvents="none" />
          {phase.kind === 'looking' ? (
            <View style={styles.looking}>
              <ActivityIndicator color={viewfinder.ink} />
              <Text style={[font(700, 15), styles.onCamera]}>Looking it up…</Text>
            </View>
          ) : null}
        </View>
        <Text style={[font(500, 15), foodText.muted, styles.hint]}>Point the camera at the barcode on the pack.</Text>
        <View style={styles.row}>
          <Pressable
            onPress={() => setTorch((t) => !t)}
            accessibilityRole="switch"
            accessibilityLabel="Flash"
            accessibilityState={{ checked: torch }}
            testID="scan-flash"
            style={({ pressed }) => [styles.flash, torch && styles.flashOn, { boxShadow: shadow.sm[scheme] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(700, 15), torch && { color: palette.onPrimary }]}>Flash {torch ? 'on' : 'off'}</Text>
          </Pressable>
          {byName}
        </View>
      </>
    );
  }

  return (
    <SafeAreaView style={styles.fill} edges={['left', 'right', 'bottom']}>
      <View style={[styles.fill, styles.column]}>
        {header}
        {body}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  column: { padding: 16, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  panel: { gap: 12 },
  // The viewfinder stays dark in both themes: it shows the camera.
  camera: { flex: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: viewfinder.fill, alignItems: 'center', justifyContent: 'center' },
  frame: { position: 'absolute', width: '78%', height: 120, borderRadius: 16, borderWidth: 3, borderColor: viewfinder.ink },
  looking: { ...StyleSheet.absoluteFill, backgroundColor: viewfinder.scrim, alignItems: 'center', justifyContent: 'center', gap: 8 },
  onCamera: { color: viewfinder.ink },
  hint: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  flash: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: palette.divider, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  flashOn: { backgroundColor: palette.primary, borderColor: palette.primary },
});
