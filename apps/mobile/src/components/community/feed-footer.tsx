import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { postCardStyle } from '@/components/ui/painter-community';
import { Skeleton } from '@/components/ui/skeleton';
import type { OlderState } from '@/lib/community-feed-loader';
import { useTheme } from '@/theme/use-theme';

export const OLDER_FAILED = 'Couldn’t load more posts.';

/**
 * Under the last post while the feed loads as you scroll: the grey shapes of a post while the next page is on its way,
 * one line with "Try again" when it failed, and nothing at the end. The failed row wraps by itself: the line takes the
 * width it needs and, when the two no longer fit (large text, a small phone), Try again drops under it, left-aligned
 * (beside it the line was squeezed to two letters a row). When they fit, the line fills the row as before.
 */
export function FeedFooter({ older, onRetry }: { older: OlderState; onRetry: () => void }) {
  const { text, space, scheme } = useTheme();
  if (older === 'loading') {
    return (
      <View testID="community-older-loading" accessible accessibilityLabel="Loading more posts" style={[postCardStyle(false, scheme), { gap: space[3] }]}>
        <View style={[styles.row, { gap: space[2.5] }]}>
          <Skeleton width={40} height={40} radius={20} />
          <View style={[styles.flex, { gap: space[2] }]}>
            <Skeleton width="45%" height={14} />
            <Skeleton width="25%" height={12} />
          </View>
        </View>
        <Skeleton height={14} />
        <Skeleton width="70%" height={14} />
      </View>
    );
  }
  if (older === 'failed') {
    return (
      <View testID="community-older-failed" style={[styles.row, styles.wrap, { gap: space[3] }]}>
        <Text style={[text('caption'), styles.grow]} accessibilityLiveRegion="polite">
          {OLDER_FAILED}
        </Text>
        <Button testID="community-older-retry" title="Try again" variant="secondary" onPress={onRetry} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  grow: { flexGrow: 1 },
  flex: { flex: 1 },
});
