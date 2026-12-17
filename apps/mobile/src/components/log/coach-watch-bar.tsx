// Watching the coach log (single active logger): a slim bar over the normal logging pages, which are read only
// below it and follow the coach's saves live (coach-watch.ts). "Continue on my phone" appears here once the coach has
// stopped (20 minutes without activity), as on the full banner.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { idleMinutes } from '@/lib/active-log-logic';
import type { CoachLogging } from '@/lib/coach-logging';
import { askBar } from '@/lib/coach-watch';
import { contentMaxWidth, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { colors, cardLevels, shadow } from '@caltracker/design-tokens';

const READ_ONLY_NOTE = 'Your coach is logging this session. You can look through it, but not change anything.';

/** The window's real insets, for what draws over the whole screen (sheets) below the bar's override. */
const WindowInsetsContext = createContext<EdgeInsets | null>(null);

/**
 * Sheets (Modals) cover the whole window, so they get the window's own insets back, not the screen's top-0 copy.
 * Today they only use the native SafeAreaView, which measures for itself; this keeps a future useSafeAreaInsets()
 * in a sheet right too.
 */
export function WindowInsets({ children }: { children: ReactNode }) {
  const window = useContext(WindowInsetsContext);
  return window ? <SafeAreaInsetsContext.Provider value={window}>{children}</SafeAreaInsetsContext.Provider> : <>{children}</>;
}

/**
 * The logging screen, with the bar on top while `coach` is given (null: the client logs, no bar). The tree stays the
 * same either way, so a hand back or reclaim keeps the client on the same page.
 */
export function CoachWatchFrame({ coach, children }: { coach: CoachLogging | null; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // Below the bar the screens must not leave room for the status bar again.
  const below = coach ? { ...insets, top: 0 } : insets;
  return (
    <View style={styles.fill}>
      {coach ? <CoachWatchBar coach={coach} top={insets.top} /> : null}
      <WindowInsetsContext.Provider value={insets}>
        <SafeAreaInsetsContext.Provider value={below}>{children}</SafeAreaInsetsContext.Provider>
      </WindowInsetsContext.Provider>
    </View>
  );
}

function CoachWatchBar({ coach, top }: { coach: CoachLogging; top: number }) {
  const { text, space, scheme } = useTheme();
  const ink = { color: colors[scheme].text };
  const idle = coach.lastActivityAt ? idleMinutes(coach.lastActivityAt, Date.now()) : 0;

  // "Ask again" turns on by itself when the 2 minutes pass.
  const [now, setNow] = useState(() => Date.now());
  const askAgainAt = coach.askAgainAt;
  useEffect(() => {
    const left = askAgainAt - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), left + 50);
    return () => clearTimeout(t);
  }, [askAgainAt]);
  const [askFailed, setAskFailed] = useState(false);
  const view = askBar({
    canReclaim: coach.canReclaim,
    asked: coach.asked,
    coolingMs: Math.max(0, askAgainAt - now),
    coachFirst: coach.coachFirst,
    live: coach.live,
    failed: askFailed,
  });

  // VoiceOver: say once that the workout became read only (the pages below no longer take changes).
  const said = useRef(false);
  useEffect(() => {
    if (said.current) return;
    said.current = true;
    AccessibilityInfo.announceForAccessibility(READ_ONLY_NOTE);
  }, []);

  return (
    <View
      testID="coach-watch-bar"
      style={[styles.bar, { backgroundColor: colors[scheme].card, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] }, { paddingTop: top + space[2], paddingBottom: space[2], paddingHorizontal: space[4] }]}
    >
      <View testID="coach-logging-banner" style={[styles.column, { gap: space[2] }]}>
        {view.mode === 'reclaim' ? (
          <>
            <Text style={[text('sectionHeading'), ink]} accessibilityRole="header" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}>
              Your coach stopped logging
            </Text>
            <Text style={[text('body'), ink]}>{`Idle for ${idle} min. You can carry on here.`}</Text>
            <Button title="Continue on my phone" testID="coach-logging-reclaim" busy={coach.reclaiming} onPress={() => void coach.reclaim()} />
          </>
        ) : (
          <>
            {/* One line (approved LT2 board); screen readers still hear the full sentence, and "Reconnecting…" when it
                changes (Android's live region; iOS reads it on focus). Once the client asked, the line says so. */}
            <Text
              testID="coach-watch-read-only"
              style={[text('sectionHeading'), ink]}
              accessibilityRole="header"
              accessibilityLabel={view.mode === 'asked' ? `${view.line}. ${READ_ONLY_NOTE}` : `${READ_ONLY_NOTE}${coach.live ? '' : ' Reconnecting…'}`}
              accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={1.6}
            >
              {view.line}
            </Text>
            <Button
              title={view.button}
              testID="coach-ask-hand-back"
              disabled={view.buttonDisabled}
              busy={coach.asking}
              onPress={() => {
                setAskFailed(false);
                void coach.ask().then((ok) => setAskFailed(!ok));
              }}
            />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  // Text on a pastel tile is always ink, never muted.
  // Painter G1 `watch`: the card surface with the edge hairline under it (no pastel band); words in the text token.
  bar: { borderBottomWidth: 1 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
});
