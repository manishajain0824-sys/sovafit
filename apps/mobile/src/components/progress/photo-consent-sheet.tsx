import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Modal } from '@/components/ui/app-modal';
import { Button } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { SheetHeader, sheetFormTop, useScrolledUnder } from '@/components/ui/sheet-header';
import { CONSENT_COPY } from '@/lib/progress-photos-logic';
import { contentMaxWidth, palette, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * The explicit opt-in for progress photos: what they are, who sees them (only the client and their coach, never the
 * community) and that they can be deleted any time. Nothing is taken or uploaded until "Turn on" is tapped.
 * Wording is a DRAFT: the product owner approves it before release (CONSENT_COPY).
 */
export function PhotoConsentSheet({
  visible,
  busy,
  error,
  onAgree,
  onClose,
}: {
  visible: boolean;
  busy: boolean;
  error: string | null;
  onAgree: () => void;
  onClose: () => void;
}) {
  const { text, space, radius, colors, sheetTitle } = useTheme();
  const header = useScrolledUnder();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex]}>
          <SheetHeader scrolled={header.scrolled}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID="photo-consent-title">
              {CONSENT_COPY.title}
            </Text>
            <CloseButton testID="photo-consent-close" onPress={onClose} />
          </SheetHeader>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: sheetFormTop, paddingBottom: space[4], gap: space[3] }}
            {...header.scrollProps}
          >
            {CONSENT_COPY.lines.map((line, i) => (
              <View key={line} style={[styles.point, { borderRadius: radius.card, padding: space[4], gap: space[3] }]}>
                <View style={[styles.mark, { backgroundColor: colors.copperText }]} />
                <Text style={[text('body'), styles.flex]} testID={`photo-consent-line-${i}`}>
                  {line}
                </Text>
              </View>
            ))}
            {error ? (
              <Text style={[text('body'), styles.error]} accessibilityLiveRegion="polite" testID="photo-consent-error">
                {error}
              </Text>
            ) : null}
          </ScrollView>
          <View style={{ paddingHorizontal: space[4], paddingBottom: space[2], gap: space[2] }}>
            <Button testID="photo-consent-agree" title={CONSENT_COPY.agree} onPress={onAgree} busy={busy} />
            <Button testID="photo-consent-not-now" variant="secondary" title={CONSENT_COPY.notNow} onPress={onClose} disabled={busy} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  point: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: palette.card },
  mark: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  error: { color: palette.error },
});
