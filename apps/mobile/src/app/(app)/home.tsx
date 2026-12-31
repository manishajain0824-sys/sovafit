import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { AgreementAsk, QuietButton } from '@/components/consent/consent-parts';
import { authCardStyle, authLeadStyle, authTitleStyle } from '@/components/ui/painter-auth';
import { Button, Card, ErrorText, Logo, Screen, TextButton } from '@/components/ui';
import { OpenInNewIcon } from '@/components/ui/icons';
import { CloseButton } from '@/components/ui/nav-buttons';
import { joinQuestion, refusedMessage, type ClaimedWorkspace, type JoinAnswer, type JoinRefusal, type JoinTarget } from '@/lib/claim';
import type { CoachAccount } from '@/lib/coach-account';
import { coachSiteUrl, signedInAs, siteHost } from '@/lib/coach-account-logic';
import { tickNow } from '@/lib/join-consent';
import { agreementQueue, askOnJoin } from '@/lib/join-consent-api';
import { joinCode } from '@/lib/join-invite';
import { useSession } from '@/lib/session';
import { useActiveLog } from '@/lib/use-active-log';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { TITLE_MAX_SCALE } from '@/lib/large-text';

/**
 * Shown only while the client has no coach: never invited, or removed. With a coach they get the tabs. A coach's own
 * account (owner or staff, no client role) gets "This is a coach account" instead (CA1): it can never join by waiting.
 */
const NOTE_ROW = { flexDirection: 'row', alignItems: 'flex-start', gap: 8 } as const;
const NOTE_TEXT = { flex: 1 } as const;

export default function Home() {
  const { removedFromWorkspace, coachAccount, pendingInvite, claimError, recheck, join } = useSession();
  if (coachAccount) return <CoachAccountScreen account={coachAccount} />;
  return (
    <AskForInvite
      removedFromWorkspace={removedFromWorkspace}
      pendingInvite={pendingInvite}
      claimError={claimError}
      recheck={recheck}
      join={join}
    />
  );
}

type AskProps = {
  removedFromWorkspace: string | null;
  /** A coach has invited this email: ask before joining (never joined on opening the app). */
  pendingInvite: ClaimedWorkspace | null;
  claimError: string | null;
  recheck: () => Promise<void>;
  join: (target: JoinTarget) => Promise<JoinAnswer>;
};

function AskForInvite({ removedFromWorkspace, pendingInvite, claimError, recheck, join }: AskProps) {
  // e.g. "You're no longer with …, so this workout wasn't saved." after a removal mid-workout.
  const { banner, dismissBanner } = useActiveLog();
  const { text, scheme } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [checking, setChecking] = useState(false);
  const [joining, setJoining] = useState(false);

  /** The last Join that was refused, and which coach it was for. */
  const [refused, setRefused] = useState<{ asked: ClaimedWorkspace; reason: JoinRefusal } | null>(null);

  async function checkAgain() {
    setRefused(null);
    setChecking(true);
    await recheck();
    setChecking(false);
  }

  // Join consent (lib/join-consent.ts): today's question until we know the switch is on and something is missing.
  const [ask, setAsk] = useState(false);
  const [health, setHealth] = useState(false);
  const [missing, setMissing] = useState(0);
  const invited = pendingInvite !== null;
  useEffect(() => {
    if (!invited || !userId) return;
    let alive = true;
    void askOnJoin(userId).then((v) => {
      if (alive && v) setAsk(true);
    });
    return () => {
      alive = false;
    };
  }, [invited, userId]);

  // A tick given for one coach's question never counts for another's.
  const invitedBy = pendingInvite?.workspaceId;
  useEffect(() => setHealth(false), [invitedBy]);

  async function joinCoach(asked: ClaimedWorkspace) {
    if (joining) return;
    if (ask && !health) {
      setMissing((n) => n + 1);
      return;
    }
    setJoining(true);
    setRefused(null);
    const tick = ask ? tickNow('join') : null;
    // The coach named on the screen when they tapped, whatever has arrived since.
    const answer = await join({ workspaceId: asked.workspaceId });
    // Agreed "by joining": only when a coach really was linked.
    if (answer.ok && tick && userId) void agreementQueue.add(userId, tick);
    if (!answer.ok) setRefused({ asked, reason: answer.reason });
    setJoining(false);
  }

  const question = pendingInvite ? { ...joinQuestion(pendingInvite.workspaceName), join: () => void joinCoach(pendingInvite) } : null;
  const problem = claimError ? (
    <ErrorText code="claim_failed">{claimError}</ErrorText>
  ) : refused ? (
    <ErrorText testID="join-refused" code={joinCode(refused.reason)}>{refusedMessage(refused, pendingInvite)}</ErrorText>
  ) : null;

  return (
    <Screen>
      <Logo />
      {banner ? (
        <Card variant="l1">
          <View style={NOTE_ROW}>
            <Text testID="log-note" style={[text('sectionHeading'), NOTE_TEXT]}>
              {banner}
            </Text>
            <CloseButton testID="log-note-ok" accessibilityLabel="Dismiss" onPress={dismissBanner} />
          </View>
        </Card>
      ) : null}
      {question && ask ? (
        <Card variant="hero" style={authCardStyle(scheme)} testID="join-invite-question">
          <Text style={authTitleStyle(scheme)} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {question.title}
          </Text>
          <Text style={authLeadStyle(scheme)}>{question.body}</Text>
          <AgreementAsk
            when="join"
            on={health}
            onToggle={() => {
              setHealth((h) => !h);
              setMissing(0);
            }}
            missing={missing}
          />
          {problem}
          <Button testID="join-invite" title={question.button} onPress={question.join} busy={joining} />
        </Card>
      ) : question ? (
        <Card variant="l1" testID="join-invite-question">
          <Text style={text('screenTitle')} accessibilityRole="header">
            {question.title}
          </Text>
          <Text style={text('body')}>{question.body}</Text>
          {problem}
          <Button testID="join-invite" title={question.button} onPress={question.join} busy={joining} />
        </Card>
      ) : (
        <Card variant="l1">
          <Text style={text('screenTitle')} accessibilityRole="header">
            Ask your coach for an invite
          </Text>
          <Text style={text('body')} testID="no-coach-explain">
            {removedFromWorkspace
              ? `You're no longer connected to ${removedFromWorkspace}. If that's a mistake, ask your coach to invite you again.`
              : 'Your coach needs to invite this email before you can join their workspace.'}
          </Text>
          {problem}
          <Button testID="check-again" title="Check again" onPress={() => void checkAgain()} busy={checking} />
        </Card>
      )}
      {question && ask ? (
        <QuietButton testID="sign-out" title="Sign out" onPress={() => void askToSignOut()} />
      ) : (
        <TextButton testID="sign-out" title="Sign out" onPress={() => void askToSignOut()} />
      )}
    </Screen>
  );
}

/** CA1: a coach signed into the client app. Opens the coach site in Safari; this screen stays. */
function CoachAccountScreen({ account }: { account: CoachAccount }) {
  const { text, space } = useTheme();
  const { session } = useSession();
  const url = coachSiteUrl(process.env.EXPO_PUBLIC_COACH_SITE_URL as string | undefined);
  return (
    <Screen>
      <Logo />
      <Card variant="l1" testID="coach-account">
        <Text style={text('screenTitle')} accessibilityRole="header" testID="coach-account-title">
          This is a coach account
        </Text>
        <Text style={text('body')} testID="coach-account-explain">
          {'You’re signed in as '}
          <Text style={styles.name}>{signedInAs(account.name, session?.user.email)}</Text>
          {'. Coaches work on the coach site, not in this app.'}
        </Text>
        <View style={{ gap: space[2] }}>
          <Button
            testID="open-coach-site"
            title="Open the coach site"
            icon={<OpenInNewIcon color={palette.onPrimary} />}
            onPress={() => void Linking.openURL(url).catch(() => undefined)}
          />
          <Text style={[text('caption'), styles.centre]} testID="coach-site-host">
            {siteHost(url)}
          </Text>
        </View>
      </Card>
      <TextButton testID="sign-out" title="Sign out" onPress={() => void askToSignOut()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { fontFamily: fontFamilyFor('sans', 800), color: palette.ink },
  centre: { textAlign: 'center' },
});
