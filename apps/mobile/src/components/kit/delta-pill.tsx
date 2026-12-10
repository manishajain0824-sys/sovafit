import { Text, View } from 'react-native';
import { deltaPill, toneColors, type DeltaKind } from './kit-style';
import { useKit } from './use-kit';

/**
 * A change pill (sits on a card; callers and SectionHeader align it): ▲/▼ + amount, or "Same" / "First time". Colour follows good/bad for the metric (`good` defaults to
 * up = good; pass `good` for metrics where down is better, like body weight), never plain up/down.
 */
export function DeltaPill({ kind, label, good }: { kind: DeltaKind; label: string; good?: boolean }) {
  const { scheme, text, space } = useKit();
  const p = deltaPill(kind, label, good);
  const c = toneColors(scheme, p.tone);
  return (
    <View accessible accessibilityLabel={p.a11y} style={{ backgroundColor: c.bg, borderRadius: 999, paddingHorizontal: space[3], paddingVertical: space[1] }}>
      <Text style={[text('caption'), { color: c.fg, fontFamily: text('button').fontFamily }]}>{p.text}</Text>
    </View>
  );
}
