import { useNavigationContainerRef, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { questionPlace } from '../../lib/join-consent';
import { agreementQueue, askExistingClient } from '@/lib/join-consent-api';
import { discardGuards } from '../../lib/discard-guards';
import { landingHref } from '../../lib/landing';
import { openSheets } from '../../lib/open-sheets';
import { popUpsToClose } from '../../lib/pop-up-pages';
import { useSession } from '@/lib/session';
import { useActiveLog } from '@/lib/use-active-log';
import { AgreementQuestion } from './agreement-question';

/** How often a yes still on the phone is tried again while the app is open (also at launch and on every return). */
const RESEND_MS = 60_000;
/** A screen or sheet opened behind the question (a link, a tapped notification) has slid in by now. */
export const RAISE_MS = 700;
const ON_DELETE = /^\/delete-account(\/|$)/;
/** On these pages nothing is brought back or started again: they are still deciding, or have just deleted. */
const LEAVING = /^\/(delete-account|account-deleted)(\/|$)/;

/**
 * Join consent for clients who have already joined (lib/join-consent.ts): covers the app with "One quick thing" when the
 * app is opened, or a coach was just linked, and the server says something is missing. Never offline (the reads fail),
 * during a workout or with one unsent: then it waits for the next open. The app stays mounted underneath, pop-ups and
 * sheets too, so nothing typed is lost and a workout is never touched. On Delete account it steps aside but stays asked;
 * what is open over the app gets out of the way first, or it would hide that page and be usable without a yes. After
 * that trip the app starts again on Today once the question is gone (see `visited`).
 */
export function AgreementGate({ children }: { children: ReactNode }) {
  const { session, workspace } = useSession();
  const { log, pending, ready } = useActiveLog();
  const pathname = usePathname();
  const router = useRouter();
  const navigation = useNavigationContainerRef();
  const signedIn = session?.user.id ?? null;
  // Only a client with a coach is asked; a coach's own account never is.
  const client = workspace ? signedIn : null;
  const place = questionPlace({ ready, hasLog: log !== null, unsent: pending.length, pathname });
  const placeNow = useRef(place);
  // Each open of the app: launch, then every return from the background.
  const [opens, setOpens] = useState(0);
  // Who is being asked; `kept` once their yes is on the phone and the question says "No connection".
  const [asking, setAsking] = useState<{ userId: string; kept: boolean } | null>(null);

  useEffect(() => {
    placeNow.current = place;
    // A workout appeared (e.g. the coach started one): gone until the next open. On Delete account it only steps aside.
    if (place === 'drop') setAsking(null);
  }, [place]);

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
    if (!client || !ready || placeNow.current !== 'cover') return;
    let current = true;
    // Also while the question is up: with no signal now, or agreed elsewhere, it goes away.
    void askExistingClient(client).then((ask) => {
      // They went to Delete account meanwhile: a question that was up stays asked, a new one never comes up there.
      if (!current || placeNow.current === 'aside') return;
      setAsking((a) => (!ask || placeNow.current !== 'cover' ? null : a?.userId === client ? a : { userId: client, kept: false }));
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

  const shown = asking !== null && asking.userId === client && place === 'cover';

  // Anything opened behind the question goes on top of it: put the question on top again.
  // That draws the page again, which ends a tap in progress unanswered: never while a finger is on it, and not when
  // nothing opened, as on the way back from Delete account (a tap can land in the very moment it is drawn again).
  const [raise, setRaise] = useState(0);
  const finger = useRef({ down: false, lifted: () => {} });
  const last = useRef({ pathname: '', openedAt: 0 });
  useEffect(() => {
    const f = finger.current;
    const l = last.current;
    const aside = place === 'aside';
    // `pathname` keeps the page Delete account was opened over: back on that one, nothing new opened.
    if (!aside && pathname !== l.pathname) Object.assign(l, { pathname, openedAt: Date.now() });
    if (!shown) {
      f.down = false; // the page is gone, and with it the end of any touch
      return aside ? undefined : openSheets.onOpened(() => (l.openedAt = Date.now()));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      f.lifted = () => {};
      timer = setTimeout(() => {
        if (f.down) f.lifted = soon;
        else setRaise((n) => n + 1);
      }, RAISE_MS);
    };
    if (Date.now() - l.openedAt < RAISE_MS) soon();
    const stop = openSheets.onOpened(soon);
    return () => {
      stop();
      clearTimeout(timer);
      f.lifted = () => {};
    };
  }, [shown, pathname, place]);
  function onTouching(down: boolean) {
    finger.current.down = down;
    if (!down) finger.current.lifted();
  }

  // Delete account opens under pop-ups and sheets: pop-ups are closed, sheets step aside. The page they were on stays
  // (closing everything would lose its sheet too). If that page never opened, the sheets are back once the question is gone.
  // So it opens only once the sheets have left the screen, and not if the question went away in the meantime. A pop-up with
  // typing in it closes without "Discard changes?", which would come up over Delete account. When a link opened Delete
  // account instead, the same is done after it: nothing over it may be used without a yes.
  const asked = useRef(false);
  asked.current = asking !== null && asking.userId === client && place !== 'drop';
  const path = useRef(pathname);
  path.current = pathname;
  const going = useRef(false);
  const cleared = useRef(false); // the next arrival on Delete account is our own: everything is out of the way already
  async function goToDelete(byLink: boolean) {
    if (going.current) return;
    going.current = true;
    if (byLink) visited.current = true; // also if they are gone again before the sheets are
    // Each wait is long enough for the question to go away, or for them to leave the page the link opened: then stop.
    const wanted = () => asked.current && (!byLink || ON_DELETE.test(path.current));
    await openSheets.putAside();
    if (wanted() && popUpsToClose(navigation.getRootState()).length > 0) {
      await discardGuards.letAllGo();
      if (!wanted()) discardGuards.holdAgain(); // nothing is closed after all, so typing is asked about as before
    }
    if (wanted()) {
      const popUps = popUpsToClose(navigation.getRootState());
      if (popUps.length > 0 || !ON_DELETE.test(path.current)) {
        visited.current = true;
        cleared.current = true;
        popUps.forEach((count) => router.dismiss(count));
        router.push('/delete-account'); // steps aside there; nothing is deleted by this tap
      }
    }
    going.current = false;
  }
  const arrived = useRef(goToDelete);
  arrived.current = goToDelete;
  useEffect(() => {
    if (place === 'aside' && asked.current && !cleared.current) void arrived.current(true);
    cleared.current = false;
  }, [place]);
  // They went to Delete account and came back: iOS then sometimes loses the page that was open, and shows Today while the
  // app believes it is still on that page. So once the question is gone they always get a fresh app on Today, as after a
  // restart: first the pages are drawn anew (`fresh`), then all but Today are closed. In that order, or a page with
  // unsaved typing would hold it up with "Discard changes?". What lives above the pages (the workout in progress, unsent
  // messages and food: app/(app)/_layout.tsx) carries on.
  const visited = useRef(false);
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    if (shown || LEAVING.test(pathname)) return;
    if (visited.current && client) setFresh((n) => n + 1);
    else openSheets.bringBack();
    visited.current = false;
  }, [shown, pathname, client]);
  useEffect(() => {
    if (fresh > 0) router.dismissTo(landingHref({ signedIn: true, hasCoach: true }));
  }, [fresh, router]);

  return (
    <View style={styles.fill}>
      <View key={fresh} style={styles.fill} accessibilityElementsHidden={shown} importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {shown ? (
        <AgreementQuestion
          raise={raise}
          onTouching={onTouching}
          userId={asking.userId}
          kept={asking.kept}
          onKept={() => setAsking((a) => (a ? { ...a, kept: true } : a))}
          onDone={() => setAsking(null)}
          onDelete={() => void goToDelete(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
