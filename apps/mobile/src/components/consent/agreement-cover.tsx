import { useEffect, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { PageAboveSheets } from '@/components/ui/app-modal';
import { openSheets } from '../../lib/open-sheets';
import { palette } from '@/theme/theme';

/**
 * The full page "One quick thing" is drawn on, above everything the app has open: iOS shows pop-ups (food, New post)
 * and sheets in their own layer, over any ordinary view. Nothing behind it is closed, so nothing typed there is lost.
 * `raise`: goes up when something may have opened since; the page is then put on top again.
 */
export function AgreementCover({ raise, onTouching, children }: { raise: number; onTouching: (down: boolean) => void; children: ReactNode }) {
  const lifted = (e: GestureResponderEvent) => onTouching(e.nativeEvent.touches.length > 0);
  useEffect(() => openSheets.cover(), []);
  const page = (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <View
        style={styles.page}
        accessibilityViewIsModal
        testID="agreement-question"
        onTouchStart={() => onTouching(true)}
        onTouchEnd={lifted}
        onTouchCancel={lifted}
      >
        {children}
      </View>
    </SafeAreaProvider>
  );
  if (Platform.OS === 'ios') return <FullWindowOverlay key={raise}>{page}</FullWindowOverlay>;
  // Android: a full page of its own. Back leaves the app, as on its first screen.
  return (
    <PageAboveSheets key={raise} visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      {page}
    </PageAboveSheets>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: palette.bg } });
