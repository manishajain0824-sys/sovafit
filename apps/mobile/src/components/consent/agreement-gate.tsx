import { usePathname } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { mayInterrupt } from '../../lib/join-consent';
import { agreementQueue, askExistingClient } from '@/lib/join-consent-api';
import { useSession } from '@/lib/session';
import { useActiveLog } from '@/lib/use-active-log';
import { palette } from '@/theme/theme';
import { AgreementQuestion } from './agreement-question';

/** How often a yes still on the phone is tried again while the app is open (also at launch and on every return). */
const RESEND_MS = 60_000;

/**
 * Join consent for clients who have already joined (lib/join-consent.ts): covers the app with "One quick thing" when the
 * app is opened, or a coach was just linked, and the server says something is missing. Never offline (the reads fail),
 * during a workout or with one unsent: then it waits for the next open. The app stays mounted underneath in the same
 * tree, so nothing typed is lost and a workout is never touched.
 */
export function AgreementGate({ children }: { children: ReactNode }) {
  const { session, workspace } = useSession();
  const { log, pending, ready } = useActiveLog();
  const pathname = usePathname();
  const signedIn = session?.user.id ?? null;
  // Only a client with a coach is asked; a coach's own account never is.
  const client = workspace ? signedIn : null;
  const calm = mayInterrupt({ ready, hasLog: log !== null, unsent: pending.length, pathname });
  const calmNow = useRef(calm);
  // Each open of the app: launch, then every return from the background.
  const [opens, setOpens] = useState(0);
  const [asking, setAsking] = useState<string | null>(null);

  useEffect(() => {
    calmNow.current = calm;
    // A workout appeared (e.g. the coach started one): step aside until the next open.
    if (!calm) setAsking(null);
  }, [calm]);

  useEffect(() => {
    let left = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') left = true;
      else if (state === 'active' && left) {
        left = false;
        setOpens((n) => n + 1);
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!client || !ready || !calmNow.current) return;
    let current = true;
    // Also while the question is up: with no signal now, or agreed elsewhere, it goes away.
    void askExistingClient(client).then((ask) => {
      if (current) setAsking(ask && calmNow.current ? client : null);
    });
    return () => {
      current = false;
    };
  }, [client, ready, opens]);

  // A yes given with no signal, or not confirmed yet.
  useEffect(() => {
    if (!signedIn) return;
    const send = () => void agreementQueue.flush(signedIn);
    send();
    const timer = setInterval(send, RESEND_MS);
    return () => clearInterval(timer);
  }, [signedIn, opens]);

  const shown = asking !== null && asking === client && calm;
  return (
    <View style={styles.fill}>
      <View style={styles.fill} accessibilityElementsHidden={shown} importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {shown ? (
        <View style={[StyleSheet.absoluteFill, styles.page]} accessibilityViewIsModal testID="agreement-question">
          <AgreementQuestion userId={asking} onDone={() => setAsking(null)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { backgroundColor: palette.bg },
});
