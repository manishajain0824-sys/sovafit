import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Screen } from '@/components/ui';
import { coachBannerHeading, idleMinutes } from '@/lib/active-log-logic';
import type { CoachLogging } from '@/lib/coach-logging';
import { loggedByLabel } from '@/lib/coach-watch';
import { useTheme } from '@/theme/use-theme';
import { chipStyle } from '@/components/ui/painter-style';

/** "Logged by Luca" on a finished workout the coach logged in a session ("Logged by coach" without a name). */
export function LoggedByCoachPill({ coachFirst = null, maxScale }: { coachFirst?: string | null; maxScale?: number }) {
  const { text, space, radius, scheme } = useTheme();
  const chip = chipStyle(false, scheme);
  return (
    <View testID="logged-by-coach" style={[styles.pill, chip.box, { borderRadius: radius.card, paddingHorizontal: space[2.5], paddingVertical: space[1] }]}>
      <Text style={[text('caption'), { color: chip.text.color }]} {...(maxScale ? { maxFontSizeMultiplier: maxScale } : {})}>{loggedByLabel(coachFirst)}</Text>
    </View>
  );
}

/**
 * Shown instead of the logging screen while the coach logs this workout from the website (single active logger):
 * the client can't edit it, and sees it in their history when the coach finishes. When the coach has stopped
 * (20 minutes without activity, or they left the business) the client can carry on on the phone.
 */
export function CoachLoggingBanner({ coach, onBack }: { coach: CoachLogging; onBack: () => void }) {
  const { text, space } = useTheme();
  const finished = coach.status === 'completed';
  const idle = coach.lastActivityAt ? idleMinutes(coach.lastActivityAt, Date.now()) : 0;
  return (
    <Screen>
      <Card variant="hero">
        <View testID="coach-logging-banner" style={{ gap: space[2] }}>
          <LoggedByCoachPill />
          <Text style={text('sectionHeading')} accessibilityRole="header">
            {coachBannerHeading(coach)}
          </Text>
          <Text style={text('body')}>
            {finished
              ? 'It is in your history, and any stickers it earned are in your album.'
              : coach.canReclaim
                ? `Idle for ${idle} min. You can carry on here.`
                : 'They are filling it in for you, so it can’t be changed here. It shows in your history when they finish.'}
          </Text>
        </View>
        {!finished && coach.canReclaim ? (
          <Button title="Continue on my phone" testID="coach-logging-reclaim" busy={coach.reclaiming} onPress={() => void coach.reclaim()} />
        ) : null}
        <Button variant="secondary" title="Back to Today" testID="coach-logging-back" onPress={onBack} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Painter G1: the kit's neutral chip (chipStyle) on the hero card.
  pill: { alignSelf: 'flex-start' },
});
