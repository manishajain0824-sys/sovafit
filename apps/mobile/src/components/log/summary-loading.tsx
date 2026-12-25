import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { groupSpace } from '@caltracker/design-tokens';
import { Card, Skeleton } from '@/components/ui';

/** While a workout summary opens: the Back button at once, then the screen's shape in grey (title, stats card, list card). */
export function SummaryLoading({ back }: { back: ReactNode }) {
  return (
    <View style={styles.gap} testID="summary-loading">
      {back}
      {/* One "Loading" stop for VoiceOver. Back stays outside it: a grouped parent would hide the button. */}
      <View style={styles.gap} accessible accessibilityLabel="Loading">
        <View style={styles.head}>
          <Skeleton width="55%" height={24} radius={8} />
          <Skeleton width="34%" height={11} />
        </View>
        <Card>
          <View style={styles.stats}>
            {[0, 1, 2].map((n) => (
              <View key={n} style={styles.stat}>
                <Skeleton width={56} height={24} radius={8} />
                <Skeleton width={40} height={8} />
              </View>
            ))}
          </View>
        </Card>
        <Card>
          <View style={styles.lines}>
            <Skeleton width="40%" height={11} />
            <Skeleton width="88%" height={11} />
            <Skeleton width="70%" height={11} />
          </View>
        </Card>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: groupSpace.betweenCards },
  head: { gap: 8 },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { gap: 8 },
  lines: { gap: 8 },
});
