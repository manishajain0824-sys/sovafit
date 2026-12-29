import { Modal } from '@/components/ui/app-modal';
import { ScrollView, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card } from '@/components/ui';
import { stackedFill, stackWhenLarge, TITLE_MAX_SCALE } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { SectionLabel } from '@/components/ui/kit-parts';
import { CloseButton } from '@/components/ui/nav-buttons';
import { linePoints, linesHeading, NO_LOAD_NOTE, type ExerciseLine, type PreviewHistory } from '@/lib/preview-history';
import { sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const BAR_H = 96;
const LINE_H = 32;
const LINE_W = 96;

/** Total-load bars, oldest to newest, drawn from zero; the newest bar is the accent, the rest are muted. */
function LoadBars({ bars }: { bars: PreviewHistory['bars'] }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...bars.map((b) => b.volumeKg));
  const slot = 100 / Math.max(bars.length, 1);
  return (
    <Svg width="100%" height={BAR_H} accessible accessibilityLabel={`Total load, last ${bars.length} sessions: ${bars.map((b) => b.label).join(', ')}`}>
      {bars.map((b, i) => {
        const h = Math.max(4, (b.volumeKg / max) * (BAR_H - 4));
        return <Rect key={b.date + i} x={`${i * slot + slot * 0.15}%`} width={`${slot * 0.7}%`} y={BAR_H - h} height={h} rx={5} fill={i === bars.length - 1 ? colors.primary : colors.track} />;
      })}
    </Svg>
  );
}

/** One exercise's top set across the sessions: a line through the sessions that had one. */
function TopSetLine({ line }: { line: ExerciseLine }) {
  const { colors } = useTheme();
  // Points of the latest kind only (see linePoints): another kind is not on the same scale.
  const pts = linePoints(line.sets).map((p) => ({ i: p.i, w: p.value }));
  const lo = Math.min(...pts.map((p) => p.w));
  const hi = Math.max(...pts.map((p) => p.w));
  const x = (i: number) => 4 + (i / Math.max(line.sets.length - 1, 1)) * (LINE_W - 8);
  const y = (w: number) => (hi === lo ? LINE_H / 2 : 4 + (1 - (w - lo) / (hi - lo)) * (LINE_H - 8));
  const d = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i)} ${y(p.w)}`).join(' ');
  return (
    <Svg width={LINE_W} height={LINE_H} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={d} stroke={colors.primary} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * The preview's History (owner approved 15 Dec): this workout's last sessions. Total load bars, then each exercise's top
 * set as a line ("Needs 2 sessions" until it has two). `history` null: not read (or offline), shown as no history.
 */
export function HistorySheet({ visible, history, onClose }: { visible: boolean; history: PreviewHistory | null; onClose: () => void }) {
  const { text, space } = useTheme();
  const none = !history || history.empty;
  const large = useLargeText();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: sheetFill }} edges={['top', 'bottom']}>
        <ScrollView testID="history-sheet" contentContainerStyle={{ padding: space[4], gap: space[2.5] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[text('screenTitle'), { flex: 1 }]} accessibilityRole="header">
              History
            </Text>
            <CloseButton testID="history-sheet-close" onPress={onClose} />
          </View>
          {none ? (
            <>
              <Text style={text('sectionHeading')}>No history yet</Text>
              <Text style={text('body')}>Your numbers show here after your first time.</Text>
              <SectionLabel>Total load</SectionLabel>
              <Card variant="l1">
                <Text style={text('body')}>Finish this workout once to see your line.</Text>
              </Card>
            </>
          ) : (
            <>
              <SectionLabel>{history.noLoad ? 'Total load' : 'Total load, last 6 sessions'}</SectionLabel>
              <Card variant="l1" testID="history-load">
                {history.noLoad ? <Text style={text('body')}>{NO_LOAD_NOTE}</Text> : <LoadBars bars={history.bars} />}
              </Card>
              <SectionLabel>{linesHeading(history.lines)}</SectionLabel>
              {history.lines.map((line) => (
                <Card variant="row" key={line.exerciseId} testID={`history-line-${line.exerciseId}`} style={[{ gap: space[3] }, stackWhenLarge(large)]}>
                  <View style={[{ flex: 1 }, stackedFill(large)]}>
                    <Text style={text('sectionHeading')}>{line.name}</Text>
                    <Text style={text('body')}>{line.topText ?? 'First time'}</Text>
                  </View>
                  {line.amrap ? null : line.needsMore ? <Text style={text('caption')}>Needs 2 sessions</Text> : <TopSetLine line={line} />}
                </Card>
              ))}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
