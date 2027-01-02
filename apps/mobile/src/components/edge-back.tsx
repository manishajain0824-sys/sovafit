import { router } from 'expo-router';
import { useMemo, useRef, type ReactNode } from 'react';
import { DeviceEventEmitter, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { edgeBackHandlers } from '@/lib/edge-back';
import { openSheets } from '@/lib/open-sheets';

/** Around the whole app: the left-edge swipe to go back for Android phones with 3-button navigation (lib/edge-back). */
export function EdgeBack({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const inset = useRef(bottom);
  inset.current = bottom;
  const pan = useMemo(
    () =>
      PanResponder.create(
        edgeBackHandlers({
          bottomInset: () => inset.current,
          canGoBack: () => router.canGoBack(),
          sheetOpen: openSheets.any,
          // The same event the Back button sends, so a screen that asks first or blocks back still does (RN's
          // BackHandler listens for it; it has no method to press Back from JavaScript).
          back: () => DeviceEventEmitter.emit('hardwareBackPress'),
        }),
      ),
    [],
  );
  if (Platform.OS !== 'android') return children;
  return (
    <View style={styles.fill} {...pan.panHandlers}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
