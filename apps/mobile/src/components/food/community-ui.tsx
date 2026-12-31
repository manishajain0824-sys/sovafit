import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { accentSmall, cardLevels, colors, radius, shadow, type ThemeName } from '@caltracker/design-tokens';
import { COMMUNITY_REPORT_REASONS, type CommunityReportReason } from '@caltracker/shared';
import { PeopleIcon } from '@/components/coach/icons';
import { ClockIcon, TickIcon } from '@/components/forms/form-icons';
import { SwitchTrack } from '@/components/metrics/parts';
import { Button, Card, Divider, ErrorText } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/ui/bottom-sheet';
import { CloseButton } from '@/components/ui/nav-buttons';
import { accentWashImage, leftEdgeLine, painterCardStyle } from '@/components/ui/painter-style';
import { fontFamilyFor } from '@/theme/fonts';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { font, foodText } from './food-type';
import { BarcodeIcon, CameraIcon } from './icons';

// The parts of the shared barcodes drawing (30 Dec 2026): Scan a barcode, Create a food, Saved, a shared food, Report wrong.

/** The 48 px icon box. */
export function IconBox({ scheme, icon }: { scheme: ThemeName; icon: 'barcode' | 'people' | 'camera' }) {
  const c = colors[scheme];
  return (
    <View style={[styles.tile, { backgroundColor: c.fill, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] }]}>
      {icon === 'barcode' ? <BarcodeIcon size={24} color={palette.copperText} /> : icon === 'camera' ? <CameraIcon size={24} color={palette.copperText} /> : <PeopleIcon size={24} color={palette.copperText} />}
    </View>
  );
}

/** A card with the curved accent line and the soft gradient: a bold line, a small one under it, and the icon box if it has one. */
export function AccentCard({ scheme, icon, title, line, testID }: { scheme: ThemeName; icon?: 'barcode' | 'people' | 'camera'; title: string; line: string; testID?: string }) {
  const a = accentSmall[scheme];
  const edge = leftEdgeLine(radius.card - 1, a.lineWidth, a.line);
  return (
    <View style={[painterCardStyle('l1', scheme), styles.accent]} testID={testID}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: accentWashImage(scheme) }]} />
      <View pointerEvents="none" style={edge.clip}>
        <View style={edge.line} />
      </View>
      {icon ? <IconBox scheme={scheme} icon={icon} /> : null}
      <View style={styles.flex}>
        <Text style={font(800, 16)}>{title}</Text>
        <Text style={[font(500, 13), foodText.muted]}>{line}</Text>
      </View>
    </View>
  );
}

const PILL = { shared: 'Shared', waiting: 'Waiting for a check', community: 'Added by the community' } as const;

export function CommunityPill({ kind, scheme }: { kind: keyof typeof PILL; scheme: ThemeName }) {
  const c = colors[scheme];
  const look = kind === 'shared' ? { bg: c.successBg, fg: c.successText } : kind === 'waiting' ? { bg: c.warningBg, fg: c.warning } : { bg: c.card, fg: c.text };
  const community = kind === 'community';
  return (
    <View style={[styles.pill, { backgroundColor: look.bg, boxShadow: shadow.sm[scheme] }, community && { borderWidth: 1.5, borderColor: c.primary, backgroundImage: accentWashImage(scheme) }]} testID={`food-pill-${kind}`}>
      {kind === 'shared' ? <TickIcon size={16} color={look.fg} /> : kind === 'waiting' ? <ClockIcon size={15} color={look.fg} /> : <PeopleIcon size={16} color={look.fg} />}
      <Text style={[font(800, 13), { color: look.fg }, styles.shrink]}>{PILL[kind]}</Text>
    </View>
  );
}

/** Create a food, after a scan: the choice to share. Off until the person turns it on. */
export function ShareCard({ on, onToggle, disabled }: { on: boolean; onToggle: () => void; disabled: boolean }) {
  return (
    <Card variant="hero" style={styles.share} testID="custom-share-card">
      <Pressable
        onPress={onToggle}
        disabled={disabled}
        accessibilityRole="switch"
        accessibilityLabel="Share with everyone"
        accessibilityState={{ checked: on, disabled }}
        testID="custom-share"
        style={({ pressed }) => [styles.shareRow, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={[font(800, 18), styles.flex]}>Share with everyone</Text>
        <SwitchTrack on={on} />
      </Pressable>
      <Text style={[font(500, 14), foodText.muted]}>Shares only the name, the numbers and the barcode. Your name is never shown. Your brand text and serving stay with you.</Text>
    </Card>
  );
}

/** A text link in the accent colour, with an icon in front if it has one. */
export function LinkLine({ title, icon, onPress, testID, start = false }: { title: string; icon?: ReactNode; onPress: () => void; testID: string; start?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => [styles.link, start && styles.linkStart, pressed && { opacity: pressedOpacity }]}>
      {icon}
      <Text style={[font(800, 15), { color: palette.copperText }]}>{title}</Text>
    </Pressable>
  );
}

export function FlagIcon({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.copperText} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6" />
    </Svg>
  );
}

/** A shared food's top card: who says so, the calories for the amount, and the three macros. */
export function CommunityHero({ scheme, kcal, grams, macros }: { scheme: ThemeName; kcal: string; grams: string | null; macros: readonly (readonly [string, string])[] }) {
  return (
    <Card variant="hero" style={styles.hero} testID="community-food">
      <CommunityPill kind="community" scheme={scheme} />
      <View style={styles.bigRow} accessible accessibilityLabel={`${kcal} kcal${grams ? `, ${grams}` : ''}`}>
        <Text style={styles.big} testID="food-kcal">
          {kcal}
        </Text>
        <Text style={[font(500, 15), foodText.muted]}>{grams ? `kcal · ${grams}` : 'kcal'}</Text>
      </View>
      <View style={styles.macros}>
        {macros.map(([label, value]) => (
          <View key={label} style={[styles.macro, { backgroundColor: colors[scheme].fill, boxShadow: shadow.sm[scheme] }]} accessible>
            <Text style={[font(500, 13), foodText.muted]}>{label}</Text>
            <Text style={font(800, 17)}>{value}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** A row of the "Amount" / "Meal" card: what it is on the left, the choice on the right; a tap changes it. */
export function ChoiceRow({ label, value, onPress, expanded, testID, line }: { label: string; value: string; onPress: () => void; expanded?: boolean; testID: string; line: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityHint="Changes it"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      testID={testID}
      style={({ pressed }) => [styles.choice, pressed && { opacity: pressedOpacity }]}
    >
      {line ? <Divider edge="top" /> : null}
      <Text style={font(500, 15)}>{label}</Text>
      <Text style={[font(800, 15), styles.shrink]}>{value}</Text>
    </Pressable>
  );
}

/** "What is wrong?" `onSend` answers with a sentence when the report did not go, null when it did (the caller closes the sheet). */
export function ReportSheet({ visible, scheme, onClose, onSend }: { visible: boolean; scheme: ThemeName; onClose: () => void; onSend: (reason: CommunityReportReason) => Promise<string | null> }) {
  const [reason, setReason] = useState<CommunityReportReason>('numbers');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setError(await onSend(reason));
    setBusy(false);
  }
  return (
    <BottomSheet visible={visible} onClose={onClose} dragToDismiss sheetTestID="report-food-sheet" scrimTestID="report-food-backdrop" bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      <View style={styles.sheetColumn}>
        <View style={styles.sheetHead}>
          <Text style={[foodText.title, styles.sheetTitle]} accessibilityRole="header">
            What is wrong?
          </Text>
          <CloseButton testID="report-food-close" onPress={onClose} />
        </View>
        <SheetScrollView style={styles.scroll} contentContainerStyle={styles.rows} alwaysBounceVertical={false}>
        <Text style={[font(500, 15), foodText.muted]}>Your name is not shown to others.</Text>
        <View style={styles.options} accessibilityRole="radiogroup">
          {COMMUNITY_REPORT_REASONS.map((r) => {
            const on = r.key === reason;
            return (
              <Pressable
                key={r.key}
                onPress={() => setReason(r.key)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={r.label}
                testID={`report-food-${r.key}`}
                style={({ pressed }) => [
                  styles.option,
                  { backgroundColor: colors[scheme].card, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] },
                  on && { borderWidth: 1.5, borderColor: colors[scheme].primary, backgroundImage: accentWashImage(scheme) },
                  pressed && { opacity: pressedOpacity },
                ]}
              >
                <View style={[styles.radio, on && styles.radioOn]} />
                <Text style={[font(700, 15), styles.flex]}>{r.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {error ? (
          <ErrorText testID="report-food-error" code="form_save_failed">
            {error}
          </ErrorText>
        ) : null}
        </SheetScrollView>
        <Button title={busy ? 'Sending…' : 'Send report'} onPress={() => void send()} disabled={busy} testID="report-food-send" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  tile: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  accent: { flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  pill: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingVertical: 4, paddingHorizontal: 12, borderRadius: 999, overflow: 'hidden' },
  share: { gap: 8 },
  shareRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  linkStart: { justifyContent: 'flex-start' },
  hero: { gap: 8 },
  bigRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 },
  big: { fontFamily: fontFamilyFor('serif', 700), fontSize: 40, lineHeight: 46, color: palette.text },
  macros: { flexDirection: 'row', gap: 8 },
  macro: { flex: 1, borderWidth: 1, borderColor: palette.divider, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 10 },
  choice: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sheet: { backgroundColor: sheetFill, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 16, paddingHorizontal: 16, maxHeight: '90%' },
  sheetColumn: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 10, flexShrink: 1 },
  // Room for the options' shadow inside the scroll's clip, at the same width.
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -4, paddingHorizontal: 4 },
  rows: { gap: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetTitle: { flex: 1, fontSize: 24, lineHeight: 29 },
  options: { gap: 10, marginBottom: 6 },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: palette.line },
  radioOn: { borderWidth: 7, borderColor: palette.primary },
});
