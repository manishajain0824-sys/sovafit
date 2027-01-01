import { useState } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cardLevels } from '@caltracker/design-tokens';
import { assistantSwitchWords } from '@caltracker/shared';
import { BottomSheet, Button, Card, ErrorText, SheetScrollView } from '@/components/ui';
import { CloseIcon, TickIcon } from '@/components/ui/icons';
import { heroGlowImage, ladderText, painterCardStyle } from '@/components/ui/painter-style';
import { useAssistantNotice } from '@/lib/assistant-choice';
import { coachFirstName } from '@/lib/coach-tab';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import owl from '../../../assets/images/sova/sova.png';

/** Today's one-time notice that the coach now has Sova (drawing switch-v2, board 3). `clear`: nothing else is on top. */
export function AssistantNotice({ clear }: { clear: boolean }) {
  const { due, answer, dismiss } = useAssistantNotice();
  const coach = useCoachProfile();
  return <AssistantNoticeSheet visible={due && clear && coach !== null} coach={coachFirstName(coach?.name)} onAnswer={answer} onDismiss={dismiss} />;
}

/**
 * What Sova may and may not read, and the choice. Pulling it down closes it and leaves the switch on, as the drawing's
 * last line says it can be changed any time; a tap beside it does nothing, so it is never closed unread by accident.
 */
export function AssistantNoticeSheet({
  visible,
  coach,
  onAnswer,
  onDismiss,
}: {
  visible: boolean;
  /** First name; null when unknown. */
  coach: string | null;
  onAnswer: (allowed: boolean) => Promise<void>;
  onDismiss: () => void;
}) {
  const { scheme, colors } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [saving, setSaving] = useState<'on' | 'off' | null>(null);
  const [failed, setFailed] = useState(false);
  const choose = async (allowed: boolean) => {
    if (saving) return;
    setSaving(allowed ? 'on' : 'off');
    setFailed(false);
    try {
      await onAnswer(allowed);
    } catch {
      setFailed(true);
    } finally {
      setSaving(null);
    }
  };
  const words = assistantSwitchWords;
  const font = (weight: 500 | 700 | 800, fontSize: number, lineHeight: number, color: string = colors.text) => ({ fontFamily: fontFamilyFor('sans', weight), fontSize, lineHeight, color });
  return (
    <BottomSheet
      visible={visible}
      dragToDismiss
      onClose={saving ? () => undefined : onDismiss}
      scrimCloses={false}
      sheetTestID="assistant-notice"
      bottomPad={{ min: 26, extra: 8 }}
      sheetStyle={[painterCardStyle('hero', scheme), styles.sheet, { backgroundImage: heroGlowImage(scheme), maxHeight: height - insets.top - 12 }]}
    >
      <View style={[styles.grab, { backgroundColor: colors.borderStrong }]} accessibilityElementsHidden importantForAccessibility="no" />
      <SheetScrollView style={styles.scroll} contentContainerStyle={styles.body} alwaysBounceVertical={false}>
        <View style={styles.head}>
          <View style={[styles.halo, { backgroundImage: `radial-gradient(circle, ${cardLevels[scheme].heroGlow} 0%, ${cardLevels[scheme].heroGlow} 45%, transparent 72%)` }]}>
            <Image source={owl} style={styles.owl} accessibilityIgnoresInvertColors accessibilityElementsHidden importantForAccessibility="no" />
          </View>
          <Text style={[ladderText('pageTitle', scheme), styles.title]} accessibilityRole="header">
            {words.noticeTitle(coach)}
          </Text>
        </View>
        <Text style={font(500, 15, 21)}>{words.noticeLead(coach)}</Text>
        <Card variant="nested" style={styles.reads}>
          {words.noticeReads(coach).map((line) => (
            <View key={line} style={styles.line}>
              <View style={styles.mark}>
                <TickIcon size={17} strokeWidth={2.4} color={colors.success} />
              </View>
              <Text style={[font(700, 14, 19), styles.fill]}>{line}</Text>
            </View>
          ))}
        </Card>
        <Text testID="assistant-notice-plans" style={font(500, 13.5, 18, colors.text2)}>{words.noticePlans}</Text>
        <View style={styles.line}>
          <View style={styles.mark}>
            <CloseIcon size={17} color={colors.text3} />
          </View>
          <Text style={[font(500, 13.5, 18, colors.text2), styles.fill]}>
            <Text style={font(800, 13.5, 18)}>{words.noticeNeverLabel}</Text> {words.noticeNever}
          </Text>
        </View>
        <Text style={font(500, 12.5, 18, colors.text2)}>{words.noticeProvider(coach)}</Text>
        {failed ? <ErrorText code="save_failed" /> : null}
        <Button testID="assistant-notice-keep" title={words.noticeKeep} onPress={() => void choose(true)} busy={saving === 'on'} disabled={saving === 'off'} />
        <Button testID="assistant-notice-off" variant="secondary" title={words.noticeOff} onPress={() => void choose(false)} busy={saving === 'off'} disabled={saving === 'on'} />
        <Text style={[font(500, 12, 17, colors.text3), styles.fine]}>{words.noticeFine(coach)}</Text>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0, paddingTop: 10, paddingHorizontal: 18, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  halo: { width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center' },
  owl: { width: 64, height: 64 },
  title: { flex: 1, fontSize: 24, lineHeight: 28 },
  reads: { gap: 8 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  mark: { marginTop: 1 },
  fill: { flex: 1 },
  fine: { textAlign: 'center' },
});
