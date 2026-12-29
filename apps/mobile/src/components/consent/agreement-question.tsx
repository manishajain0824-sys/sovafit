import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { AuthShell } from '@/components/auth-shell';
import { Button } from '@/components/ui';
import { pressContinue, tickNow } from '@/lib/join-consent';
import { agreementQueue } from '@/lib/join-consent-api';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { useAppearanceKey } from '@/theme/use-appearance';
import { AgreementCover } from './agreement-cover';
import { AgreementAsk, ConsentBanner, PageLink, QuietButton } from './consent-parts';

/**
 * "One quick thing": asked once of a client who joined before the box existed (or in an older app). `kept`: Continue
 * was pressed with no signal, so the yes and its time are on the phone and the next Continue carries on. The gate holds it,
 * because this goes away while Delete account is open and must come back as it was. An unrecorded tick comes back empty.
 * `raise` draws the page again to put it on top (agreement-cover.tsx): the answer is held here, outside that page, or a
 * tick made just before would be lost.
 */
export function AgreementQuestion({
  raise,
  onTouching,
  userId,
  kept,
  onKept,
  onDone,
  onDelete,
}: {
  raise: number;
  /** A finger is on the page, or the last one left it. */
  onTouching: (down: boolean) => void;
  userId: string;
  kept: boolean;
  onKept: () => void;
  onDone: () => void;
  onDelete: () => void;
}) {
  const [ticked, setTicked] = useState(kept);
  const [missing, setMissing] = useState(0);
  const [busy, setBusy] = useState(false);
  // Drawn again when the Appearance changes, as the navigator is; the tick above stays.
  const appearanceKey = useAppearanceKey();

  useEffect(() => {
    Keyboard.dismiss();
  }, [raise]);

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
    if (result === 'missing') setMissing((n) => n + 1);
    else if (result === 'offline') onKept();
    else onDone();
  }

  function openDelete() {
    if (busy) return; // Continue is being answered (4 s at most)
    onDelete();
  }

  return (
    <AgreementCover raise={raise} onTouching={onTouching}>
      <AuthShell
        key={appearanceKey}
        title="One quick thing"
        note="We now ask everyone for this, so you know what your coach can see and use. We only ask once."
        below={<PageLink testID="agreement-delete-account" title="Delete account" onPress={openDelete} />}
      >
        <AgreementAsk
          when="continue"
          on={ticked}
          onToggle={() => {
            if (busy || kept) return; // already agreed: the yes is recorded
            setTicked((t) => !t);
            setMissing(0);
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
    </AgreementCover>
  );
}
