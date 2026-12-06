import { usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { badgeLabel, localDateOf } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { BigButton } from '@/components/coach/big-button';
import { CoachMealsButton } from '@/components/coach/coach-meals-button';
import { ChatIcon } from '@/components/coach/icons';
import { Hero } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { chatInStack, COACH_CHAT_HREF, openChatFrom } from '@/lib/coach-nav';
import { coachFirstName, coachSinceLabel, goalCountdown } from '@/lib/coach-tab';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useUnreadCount } from '@/lib/use-messages';
import { palette, radius, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/**
 * The Coach screen (TH5), opened from the coach's photo and name in the chat header (build 13): who the coach is (photo with a copper ring, name,
 * business, since when, their bio), the goal they set (the copper hero), and at the bottom Message <coach> (the one
 * copper button, with the unread count) and Recipes from <coach>. Community is a tab now, so its button is gone. Every
 * line comes from real data and hides when empty. Back (‹) and Message <coach> both return to the chat underneath
 * (never a second chat on top).
 */
export default function CoachProfileScreen() {
  const { text, colors, lift } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const navState = useRootNavigationState();
  // Null while loading, when there is no coach link, or on first launch offline: the name then says "Your coach".
  const coach = useCoachProfile();
  const timeZone = useMemo(zone, []);
  const name = coach?.name.trim() || null;
  const first = coachFirstName(name);
  const since = coachSinceLabel(coach?.joinedAt, timeZone);
  const bio = coach?.bio.trim() || null;
  const goal = coach?.goal ?? null;
  const countdown = goal ? goalCountdown(goal.targetDate, localDateOf(new Date(), timeZone)) : null;
  const unread = badgeLabel(useUnreadCount());

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.column}>
        <View style={styles.top}>
          <BackButton testID="coach-back" accessibilityLabel={first ? `Back to your chat with ${first}` : 'Back to your chat'} fallback={COACH_CHAT_HREF} />
        </View>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.who} accessibilityRole="header">
            <View style={styles.ring}>
              <CoachAvatar name={name ?? 'Coach'} url={coach?.avatarUrl ?? null} size={132} />
            </View>
            <Text style={[text('screenTitle'), styles.name]} testID="coach-name" numberOfLines={2} maxFontSizeMultiplier={1.3}>{name ?? 'Your coach'}</Text>
            {coach?.businessName ? <Text style={[text('sectionHeading'), styles.business]} numberOfLines={1}>{coach.businessName}</Text> : null}
            {since ? <Text style={[text('body'), styles.muted]} testID="coach-since">{since}</Text> : null}
          </View>

          {bio ? (
            <View style={[styles.about, lift()]} testID="coach-about">
              <Text style={[text('caption'), styles.kicker]}>{first ? `About ${first}` : 'About your coach'}</Text>
              <Text style={[text('body'), styles.bio]}>{bio}</Text>
            </View>
          ) : null}

          {goal ? (
            <Hero testID="coach-goal" style={styles.goal}>
              <View style={styles.goalRow}>
                <View style={styles.goalText}>
                  <Text style={[text('caption'), styles.kicker]}>{first ? `Your goal with ${first}` : 'Your goal'}</Text>
                  <Text style={[text('sectionHeading'), styles.goalTitle]}>{goal.goal}</Text>
                </View>
                {countdown ? (
                  <View style={styles.countdown} testID="coach-goal-countdown">
                    {countdown.number ? <Text style={[text('bigNumber'), styles.countdownNumber, { color: colors.copperText }]} maxFontSizeMultiplier={1.4}>{countdown.number}</Text> : null}
                    <Text style={[text('caption'), styles.countdownLabel]}>{countdown.label}</Text>
                  </View>
                ) : null}
              </View>
            </Hero>
          ) : null}
        </ScrollView>

        <View style={styles.buttons}>
          <BigButton
            testID="coach-open-chat"
            label={first ? `Message ${first}` : 'Message your coach'}
            icon={<ChatIcon color={colors.onPrimary} />}
            tone="primary"
            badge={unread ? `${unread} new` : null}
            onPress={() => {
              const how = openChatFrom(pathname, chatInStack(navState));
              if (how === 'dismissTo') router.dismissTo(COACH_CHAT_HREF);
              else if (how === 'push') router.push(COACH_CHAT_HREF);
              else if (how === 'navigate') router.navigate(COACH_CHAT_HREF);
            }}
          />
          <CoachMealsButton firstName={first} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  // On iPad and wider the profile keeps a readable centred column.
  column: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  top: { paddingHorizontal: space[4], paddingTop: space[2], alignItems: 'flex-start' },
  scroll: { paddingHorizontal: space[4], paddingTop: space[6], paddingBottom: space[6] },
  who: { alignItems: 'center', gap: space[1] },
  // The copper ring round the coach's photo (brand: a mark, not text).
  ring: { padding: 3, borderRadius: 999, borderWidth: 2, borderColor: palette.brand },
  name: { fontSize: 40, marginTop: space[4], textAlign: 'center' },
  business: { fontSize: 17 },
  muted: { color: palette.text2 },
  about: { marginTop: 22, padding: space[4.5], gap: space[2], borderRadius: radius.card, backgroundColor: palette.card },
  kicker: { color: palette.text2, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.1 },
  bio: { fontSize: 16, lineHeight: 24 },
  goal: { marginTop: space[6] },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: space[2.5] },
  goalText: { flex: 1, gap: 4 },
  goalTitle: { fontSize: 17 },
  countdown: { alignItems: 'flex-end' },
  countdownNumber: { fontSize: 34 },
  countdownLabel: { color: palette.text2 },
  buttons: { gap: space[3], paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[2] },
});
