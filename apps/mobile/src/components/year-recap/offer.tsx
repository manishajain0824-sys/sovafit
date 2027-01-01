// "Your <year> climb is ready": offered once a year, in January, to a client on Today with a recap to show.
// On 1 January it waits for the New Year greeting to finish (`greetingClosed`, from <NewYearGreeting onDone>); on any
// other January day it shows on the first app open. Never over the welcome, a workout or a form.
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { localToday, recapOfferDue, recapSummary } from '@caltracker/shared';
import { BottomSheet, Button, SheetScrollView, TextButton } from '@/components/ui';
import { sheetMaxHeight } from '@/components/log-v2/history-sheet';
import { bottomSheetStyle } from '@/components/ui/painter-logger';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { useSession } from '@/lib/session';
import { useYearRecap } from '@/lib/use-year-recap';
import { useWelcomeState } from '@/lib/welcome-gate';
import { readOfferedYear, saveOfferedYear } from '@/lib/year-recap-api';
import { useTheme } from '@/theme/use-theme';
import owl from '../../../assets/images/sova/coach-new-year.png';

/** `greetingClosed`: true once the New Year animation is done or closed (or never played today). */
export function YearRecapOffer({ greetingClosed }: { greetingClosed: boolean }) {
  const state = useYearRecap();
  const userId = useSession().session?.user.id ?? null;
  const { showing: welcoming } = useWelcomeState();
  const pathname = usePathname();
  const { text, scheme, space, radius, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const ready = state.status === 'ready' && userId !== null && !welcoming && pathname === '/today';

  useEffect(() => {
    if (!ready || state.status !== 'ready' || !userId) return;
    let alive = true;
    void readOfferedYear(userId)
      .then(async (offeredYear) => {
        if (!alive || !recapOfferDue({ today: localToday(), greetingClosed, offeredYear })) return;
        setOpen(true);
        await saveOfferedYear(userId, state.recap.year);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ready, userId, greetingClosed]);

  if (state.status !== 'ready') return null;
  const o = recapSummary(state.recap).offer;
  return (
    <BottomSheet visible={open} onClose={() => setOpen(false)} dragToDismiss
      sheetStyle={[bottomSheetStyle(scheme), { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, maxHeight: sheetMaxHeight(height, insets.top), padding: space[6], paddingBottom: insets.bottom + space[4] }]}
    >
      <SheetScrollView contentContainerStyle={styles.body} testID="year-recap-offer">
        {/* Approved v4 screen 1: owl top left, a left-aligned two-line heading with the accent, the line under it. */}
        <Image source={owl} style={styles.owl} resizeMode="contain" accessible={false} />
        <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {o.heading}
          {'\n'}
          <Text style={{ color: colors.accentText }}>{o.accent}</Text>
        </Text>
        <Text style={text('body')}>{o.line}</Text>
        <Button
          title={o.start}
          onPress={() => {
            setOpen(false);
            router.push('/year-recap');
          }}
        />
        <TextButton title={o.later} onPress={() => setOpen(false)} />
        <Text style={[text('caption'), styles.center]}>{o.fine}</Text>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, alignItems: 'stretch', paddingBottom: 8 },
  owl: { width: 96, height: 96, alignSelf: 'flex-start' },
  center: { textAlign: 'center' },
});
