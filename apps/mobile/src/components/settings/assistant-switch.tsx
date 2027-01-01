import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { accentSmall, radius } from '@caltracker/design-tokens';
import { assistantSwitchWords } from '@caltracker/shared';
import { SwitchRow } from '@/components/metrics/parts';
import { AccentEdge } from '@/components/ui/accent-edge';
import { Divider } from '@/components/ui/divider';
import { accentWashImage } from '@/components/ui/painter-style';
import { ErrorText } from '@/components/ui/text-field';
import type { AssistantChoice } from '@/lib/assistant-choice-logic';
import { useTheme } from '@/theme/use-theme';

/**
 * "My coach's AI assistant may read my data" (drawing switch-v2), the last row of Profile's Privacy card: the soft
 * accent wash and the accent line, which curves with the card's bottom corner. Saved first; a failed save changes nothing.
 */
export function AssistantSwitch({ choice, coach, set }: { choice: AssistantChoice; coach: string | null; set: (allowed: boolean) => Promise<void> }) {
  const { space, scheme } = useTheme();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await set(!choice.allowed);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const words = assistantSwitchWords;
  return (
    <View style={{ paddingHorizontal: space[3], paddingVertical: space[3], backgroundImage: accentWashImage(scheme) }}>
      <Divider edge="top" />
      <View pointerEvents="none" style={styles.clip}>
        {/* Starts above the row, so only the bottom end curves (the row above is square there). */}
        <View style={styles.tall}>
          <AccentEdge radius={radius.card - 1} width={accentSmall[scheme].lineWidth} tint={accentSmall[scheme].line} />
        </View>
      </View>
      <SwitchRow
        testID="settings-assistant"
        label={words.rowLabel}
        note={(choice.allowed ? words.rowOn : words.rowOff)(coach)}
        on={choice.allowed}
        disabled={saving}
        onToggle={() => void toggle()}
        last
      />
      {failed ? <ErrorText code="save_failed" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The list tucks its last row's divider 1 px under the card's edge (settings-list.tsx); this row has none to hide.
  clip: { position: 'absolute', top: 0, bottom: 1, left: 0, width: 16, overflow: 'hidden' },
  tall: { position: 'absolute', top: -2 * radius.card, bottom: 0, left: 0, right: 0 },
});
