import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View, type HostInstance } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { PRIVACY_URL, TERMS_URL, type ErrorCode } from '@caltracker/shared';
import { TickIcon } from '@/components/forms/form-icons';
import { useShowInScreen } from '@/components/ui/screen';
import { ladderText } from '@/components/ui/painter-style';
import { reportErrorShown } from '@/lib/error-shown';
import { useLargeText } from '@/lib/use-large-text';
import { longWordMaxScale } from '@/lib/word-fit';
import { fontFamilyFor } from '@/theme/fonts';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// Join consent's shared pieces (drawn 24 Dec 2026, ~/sovafit-ops/feedback/2026-12-24-join-consent): the join screen,
// "Join <business>?" and "One quick thing". Used only while the switch is on (lib/join-consent.ts). Draft words: the
// lawyer approves the final ones, and a changed text needs a new version in packages/shared/src/agreements/versions.ts.

const HEALTH_LABEL = 'Sovafit and my coach may keep and use my health and body data to coach me.';
const HEALTH_HELPER =
  'For example weight, measurements, body scans and workouts. Sovafit can’t work without it. To stop later, delete your account in Settings.';
const WORDS = {
  join: {
    missing: 'Tick this box to join. Your coach needs this to coach you.',
    legal: 'By joining you agree to the Terms. Our Privacy Policy says what we keep and why.',
  },
  continue: {
    missing: 'Tick this box to continue. Your coach needs this to coach you.',
    legal: 'By continuing you agree to the Terms. Our Privacy Policy says what we keep and why.',
  },
} as const;
export const ADULT_MISSING = 'Tick this box to confirm you’re 18 or older.';

/**
 * Everything the agreement is about, in one piece, so a screen can't record a yes without showing all of it.
 * `missing`: how many times the button was pressed without the tick (0: nothing to say). Every press shows the message
 * again: it scrolls into view and is read out.
 */
export function AgreementAsk({ on, onToggle, missing, when }: { on: boolean; onToggle: () => void; missing: number; when: keyof typeof WORDS }) {
  const { scheme } = useTheme();
  const words = WORDS[when];
  return (
    <>
      <ConsentTick
        testID="health-tick"
        label={HEALTH_LABEL}
        helper={HEALTH_HELPER}
        on={on}
        onToggle={onToggle}
        {...(missing > 0 ? { error: { code: 'health_consent_required' as const, text: words.missing, press: missing } } : {})}
      />
      <View>
        <Text testID="consent-legal" style={ladderText('secondary', scheme)}>
          {words.legal}
        </Text>
        <View style={styles.links}>
          <LegalLink testID="consent-terms" title="Terms" url={TERMS_URL} />
          <LegalLink testID="consent-privacy" title="Privacy Policy" url={PRIVACY_URL} />
        </View>
      </View>
    </>
  );
}

function LegalLink({ title, url, testID }: { title: string; url: string; testID: string }) {
  const { text } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      accessibilityRole="link"
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={[text('sectionHeading'), styles.underline]}>{title}</Text>
    </Pressable>
  );
}

/** A box with its label, a helper line and, when it is missing, a red edge and what to do. */
export function ConsentTick({
  on,
  onToggle,
  label,
  helper,
  error,
  testID,
}: {
  on: boolean;
  onToggle: () => void;
  label: string;
  helper?: string;
  error?: { code: ErrorCode; text: string; press?: number };
  testID: string;
}) {
  const { text, scheme } = useTheme();
  const large = useLargeText();
  return (
    <View>
      <Pressable
        testID={testID}
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={label}
        accessibilityHint={error?.text ?? helper}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View testID={`${testID}-box`} style={[styles.box, large && styles.boxLarge, on && styles.boxOn, error && styles.boxMissing]}>
          {on ? <TickIcon size={large ? 20 : 16} color={palette.onPrimary} /> : null}
        </View>
        <Text style={[text('body'), styles.fill]}>{label}</Text>
      </Pressable>
      {helper || error ? (
        <View testID={`${testID}-under`} style={[styles.under, large && styles.underLarge]}>
          {helper ? <Text style={ladderText('secondary', scheme)}>{helper}</Text> : null}
          {error ? <MissingLine {...error} testID={`${testID}-error`} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Counts a shown error (its code, never its words) and says it out loud, as ErrorText does. */
function useSaid(words: string, code?: ErrorCode, press?: number) {
  useEffect(() => {
    if (code) reportErrorShown(code);
  }, [words, code]);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(words);
  }, [words, press]);
}

/** `press`: the press it answers; given, the message scrolls into view on each one. */
function MissingLine({ code, text: words, press, testID }: { code: ErrorCode; text: string; press?: number; testID: string }) {
  const { scheme } = useTheme();
  useSaid(words, code, press);
  const line = useRef<HostInstance>(null);
  const show = useShowInScreen();
  useEffect(() => {
    if (press) show(line);
  }, [press, show]);
  return (
    <View ref={line} testID={testID} style={styles.missing}>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={palette.error} strokeWidth={2.2} strokeLinecap="round" accessibilityElementsHidden importantForAccessibility="no">
        <Circle cx={12} cy={12} r={9} />
        <Path d="M12 7.5v5.5M12 16.5h.01" />
      </Svg>
      <Text style={[ladderText('secondary', scheme), styles.missingText]}>{words}</Text>
    </View>
  );
}

const TONES = {
  /** Joining with no signal. */
  error: { fill: palette.errorBg, text: palette.error },
  /** Continuing with no signal: nothing is wrong. */
  note: { fill: palette.fill, text: palette.text2 },
  /** This email already has an account. */
  plain: { fill: palette.track, text: palette.text },
} as const;

/** What stands beside a banner's words, both sides together: the page's gutter (16), the card's padding (18) and line, the banner's padding (12). */
const BESIDE_BANNER_TEXT = 96;

/** The message just above the button. `code`: count it as a shown error. */
export function ConsentBanner({ tone, code, children, testID }: { tone: keyof typeof TONES; code?: ErrorCode; children: string; testID: string }) {
  const { text } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  // At the largest text a long word ("connection") stops growing where it fills its line, instead of breaking inside.
  const maxScale = longWordMaxScale(children, text('body').fontSize ?? 0, Math.min(width, contentMaxWidth) - BESIDE_BANNER_TEXT, fontScale);
  useSaid(children, code);
  return (
    <View testID={testID} style={[styles.banner, { backgroundColor: TONES[tone].fill }]}>
      <Text {...(maxScale ? { maxFontSizeMultiplier: maxScale } : {})} style={[text('body'), styles.bannerText, { color: TONES[tone].text }]}>
        {children}
      </Text>
    </View>
  );
}

/** "Not now", "Sign out": bold and centred, not underlined. */
export function QuietButton({ title, onPress, testID }: { title: string; onPress: () => void; testID: string }) {
  const { text } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" hitSlop={4} style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}>
      <Text style={[text('sectionHeading'), styles.centre]}>{title}</Text>
    </Pressable>
  );
}

/** A quiet link on the page itself, under the card: small, text2, underlined (drawn 25 Dec 2026). */
export function PageLink({ title, onPress, testID }: { title: string; onPress: () => void; testID: string }) {
  const { scheme } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="link" style={({ pressed }) => [styles.pageLink, pressed && styles.pressed]}>
      <Text style={[ladderText('secondary', scheme), styles.pageLinkText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pressed: { opacity: pressedOpacity },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: tapTarget.min },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: palette.line, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  boxLarge: { width: 34, height: 34 },
  boxOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  boxMissing: { borderColor: palette.error },
  // Under the label: the box (26) and the gap (12).
  under: { marginLeft: 38, gap: 4 },
  underLarge: { marginLeft: 0 },
  missing: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  missingText: { flex: 1, fontFamily: fontFamilyFor('sans', 700), color: palette.error },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  link: { minHeight: tapTarget.min, minWidth: tapTarget.min, justifyContent: 'center', paddingHorizontal: 2 },
  underline: { textDecorationLine: 'underline' },
  banner: { borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  bannerText: { fontFamily: fontFamilyFor('sans', 700), lineHeight: 21 },
  quiet: { minHeight: tapTarget.min, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 8 },
  centre: { textAlign: 'center' },
  pageLink: { minHeight: tapTarget.min, minWidth: tapTarget.min, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 12 },
  // 14, as drawn: a step up from the ladder's 13.
  pageLinkText: { fontSize: 14, lineHeight: 20, textAlign: 'center', textDecorationLine: 'underline' },
});
