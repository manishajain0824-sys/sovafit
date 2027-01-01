// "Your <year> climb is ready": offered once a year, in January, to a client on Today with a recap to show.
// On 1 January it waits for the New Year greeting to finish (`greetingClosed`, from <NewYearGreeting onDone>); on any
// other January day it shows on the first app open. Never over the welcome, a workout or a form.
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text } from 'react-native';
import { localToday, recapOfferDue, recapSummary } from '@caltracker/shared';
import { BottomSheet, Button, SheetScrollView, TextButton } from '@/components/ui';
import { sheetSurface } from '@/components/ui/painter-sheet';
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
  const { text, scheme, space } = useTheme();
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
    <BottomSheet visible={open} onClose={() => setOpen(false)} sheetStyle={[sheetSurface(scheme), { padding: space[6] }]}>
      <SheetScrollView contentContainerStyle={styles.body} testID="year-recap-offer">
        <Image source={owl} style={styles.owl} resizeMode="contain" accessible={false} />
        <Text style={[text('screenTitle'), styles.center]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {o.heading} {o.accent}
        </Text>
        <Text style={[text('body'), styles.center]}>{o.line}</Text>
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
  owl: { width: 120, height: 120, alignSelf: 'center' },
  center: { textAlign: 'center' },
});
