import { useEffect, useState } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { Button } from '@/components/ui';
import { pressContinue, tickNow } from '@/lib/join-consent';
import { agreementQueue } from '@/lib/join-consent-api';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { useAppearanceKey } from '@/theme/use-appearance';
import { AgreementAsk, ConsentBanner, QuietButton } from './consent-parts';

/** "One quick thing": asked once of a client who joined before the box existed (or in an older app). */
export function AgreementQuestion({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [ticked, setTicked] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Continue was pressed with no signal: the yes and its time are on the phone. The next Continue carries on.
  const [kept, setKept] = useState(false);
  // Drawn again when the Appearance changes, as the navigator is; the tick above stays.
  const appearanceKey = useAppearanceKey();

  useEffect(() => {
    Keyboard.dismiss();
    // Android's Back leaves the app, as on its first screen; it never goes back in the app underneath.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);

  async function carryOn() {
    if (busy) return;
    setBusy(true);
    const result = await pressContinue({
      ticked,
      kept,
      keep: () => void agreementQueue.add(userId, tickNow('existing_client')),
      send: () => agreementQueue.flush(userId),
    });
    setBusy(false);
    if (result === 'missing') setMissing(true);
    else if (result === 'offline') setKept(true);
    else onDone();
  }

  return (
    <AuthShell key={appearanceKey} title="One quick thing" note="We now ask everyone for this, so you know what your coach can see and use. We only ask once.">
      <AgreementAsk
        when="continue"
        on={ticked}
        onToggle={() => {
          if (busy || kept) return; // already agreed: the yes is recorded
          setTicked((t) => !t);
          setMissing(false);
        }}
        missing={missing}
      />
      {kept ? (
        <ConsentBanner testID="agreement-offline" tone="note">
          No connection. You can carry on: we’ll save your answer when you’re back online.
        </ConsentBanner>
      ) : null}
      <Button testID="agreement-continue" title="Continue" onPress={() => void carryOn()} busy={busy} />
      <QuietButton testID="agreement-sign-out" title="Sign out" onPress={() => void askToSignOut()} />
    </AuthShell>
  );
}
