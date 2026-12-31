import { PermissionStatus, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { barcodeLookupChain, foodLoadErrorMessage, type LoggableFood } from '@caltracker/shared';
import { AccentCard, IconBox, LinkLine } from '@/components/food/community-ui';
import { FoodSkeleton } from '@/components/food/food-ui';
import { CameraIcon } from '@/components/food/icons';
import { ScanViewfinder } from '@/components/food/scan-viewfinder';
import { painterCardStyle } from '@/components/ui/painter-style';
import { shadow } from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from '@/components/food/food-type';
import { Button, Card, ErrorText, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { resolveScan, type ScanResult } from '@/lib/barcode-scan';
import { FoodCallError, keepScannedQuietly, lookupBarcode, lookupCommunityBarcode, lookupWorkspaceBarcode } from '@/lib/food-items-api';
import { setPickedFood, setScannedNote } from '@/lib/food-pick';
import { useLabelPhoto } from '@/lib/label-photo-flag';
import { tapHaptic } from '@/lib/log-notifications';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity } from '@/theme/theme';

type Phase = { kind: 'scanning' } | { kind: 'looking' } | { kind: 'not_found'; code: string } | { kind: 'invalid' } | { kind: 'error'; text: string };

/**
 * Scan a barcode to log a food. The camera asks for permission only when this screen opens (the person tapped Scan);
 * the picture never leaves the phone, only the digits go to the existing food lookup. Lookup order: a food someone in
 * this workspace saved for the barcode (one database read), then Open Food Facts (only on a workspace miss), then a food
 * someone chose to share ("Added by the community"). A hit opens the food detail (serving picker, then add as usual); a
 * miss offers Create a food with the digits kept, and the saved
 * food is found by the next scan. Where the label photo is on (label-photo-flag.ts), a miss first offers "Photograph the label"
 * (food/label), which fills Create a food from the pack's nutrition table.
 */
export default function ScanFoodScreen() {
  const { scheme } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ day?: string }>();
  const labelPhoto = useLabelPhoto();
  const { session, workspace } = useSession();
  const workspaceId = workspace?.workspaceId ?? null;
  const me = session?.user.id ?? null;
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning' });
  const [torch, setTorch] = useState(false);
  // The camera reports the same code many times a second: only the first one is looked up.
  const busy = useRef(false);
  // False once the screen is closed: a lookup that finishes later must not open a screen over where the person went.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && permission.status === PermissionStatus.UNDETERMINED) void requestPermission();
  }, [permission, requestPermission]);

  const onScanned = useCallback(
    async ({ data }: { data: string }) => {
      if (busy.current) return;
      busy.current = true;
      tapHaptic();
      setPhase({ kind: 'looking' });
      setTorch(false);
      try {
        const lookup = barcodeLookupChain<LoggableFood>((code) => (workspaceId ? lookupWorkspaceBarcode(workspaceId, me, code) : Promise.resolve(null)), lookupBarcode, lookupCommunityBarcode);
        const r: ScanResult<LoggableFood> = await resolveScan(data, lookup);
        if (!alive.current) return;
        if (r.kind === 'found') {
          setPickedFood(r.food);
          // Kept in Saved > Foods (best effort: a scan still works offline or before the table exists).
          // The food opens at once; its page says "Saved" if that happens within ~1 s. Errors are swallowed.
          if (me) setScannedNote(keepScannedQuietly(me, r.food.versionId));
          router.replace({ pathname: '/food/detail', params: params.day ? { day: params.day } : {} });
          return;
        }
        setPhase(r.kind === 'not_found' ? { kind: 'not_found', code: r.code } : { kind: 'invalid' });
      } catch (e) {
        if (!alive.current) return;
        setPhase({ kind: 'error', text: foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal) });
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
  const searchByName = () => router.replace({ pathname: '/food/search', params: params.day ? { day: params.day } : {} });
  const byName = <TextButton title="Search by name" testID="scan-by-name" onPress={searchByName} />;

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
    const create = () => router.replace({ pathname: '/food/custom', params: { barcode: phase.code, ...(params.day ? { day: params.day } : {}) } });
    const byNameLink = <LinkLine title="Search by name" testID="scan-by-name" onPress={searchByName} />;
    const top = (words: string) => (
      <>
        <Card variant="hero" style={styles.panel}>
          <IconBox scheme={scheme} icon="barcode" />
          <Text style={font(800, 18)} accessibilityRole="header">
            We don&apos;t know this one yet
          </Text>
          <Text style={[font(500, 15), foodText.muted]}>
            Barcode {phase.code}. {words}
          </Text>
        </Card>
        <AccentCard scheme={scheme} icon="people" title="You can help others" line="Sharing is your choice. It is off unless you turn it on." testID="scan-share-note" />
      </>
    );
    // Where the label photo is on (label-photo-flag.ts) the photo is the main button; otherwise typing it in is.
    body = labelPhoto ? (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} alwaysBounceVertical={false} testID="scan-not-found">
        {top('Photograph the nutrition table and we fill in the numbers. The photo is read on your phone. It is never uploaded or saved.')}
        <View style={styles.bottom}>
          <Button title="Photograph the label" icon={<CameraIcon size={20} color={palette.onPrimary} />} iconFirst testID="scan-label" onPress={() => router.replace({ pathname: '/food/label', params: { barcode: phase.code, ...(params.day ? { day: params.day } : {}) } })} />
          <Button title="Type it in" variant="secondary" testID="scan-create" onPress={create} />
          <Button title="Scan again" variant="secondary" testID="scan-again" onPress={again} />
          {byNameLink}
        </View>
      </ScrollView>
    ) : (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} alwaysBounceVertical={false} testID="scan-not-found">
        {top('Type it in from the pack. Next time, one scan finds it.')}
        <View style={styles.bottom}>
          <Button title="Type it in" testID="scan-create" onPress={create} />
          <Button title="Scan again" variant="secondary" testID="scan-again" onPress={again} />
          {byNameLink}
        </View>
      </ScrollView>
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
        <ScanViewfinder torch={torch} looking={phase.kind === 'looking'} onScanned={(r) => void onScanned(r)} />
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
  // The cards' shadows need the gutter inside the scroll's clip.
  scroll: { flex: 1, marginHorizontal: -16 },
  scrollBody: { flexGrow: 1, gap: 12, paddingHorizontal: 16 },
  bottom: { marginTop: 'auto', gap: 10 },
  hint: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  flash: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: palette.divider, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  flashOn: { backgroundColor: palette.primary, borderColor: palette.primary },
});
