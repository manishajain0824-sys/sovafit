import { StyleSheet, View } from 'react-native';
import { groupSpace } from '@caltracker/design-tokens';
import { space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Card } from './card';
import { chatRowStyle } from './painter-coach';
import { Skeleton } from './skeleton';

/** Community feed while the first read is on the way (pic-4): one post card in grey shapes. Same slow fade as every Skeleton. */
export function CommunityFeedShapes({ label = 'Loading posts' }: { label?: string }) {
  return (
    <View style={styles.stack} accessible accessibilityLabel={label} testID="community-loading">
      <Skeleton width="36%" height={10} radius={5} />
      <Card>
        <View style={styles.postHead}>
          <Skeleton width={36} height={36} radius={18} />
          <View style={styles.lines}>
            <Skeleton width="34%" height={10} />
            <Skeleton width="18%" height={8} />
          </View>
        </View>
        <Skeleton width="100%" height={10} />
        <Skeleton width="72%" height={10} />
        <Skeleton width="100%" height={140} radius={12} />
      </Card>
    </View>
  );
}

/** The chat list's first load (pic-4): three rows, a tile, two lines and a short time on the right; the last tile is round.
 * Each row is a card like the loaded rows (chatRowStyle), so nothing changes shape when the chats arrive. */
export function ChatListShapes() {
  const { scheme } = useTheme();
  return (
    <View style={styles.list} accessible accessibilityLabel="Loading chats" testID="chat-list-loading">
      {[0, 1, 2].map((n) => (
        <View key={n} style={[styles.chatRow, chatRowStyle(scheme)]} testID="chat-list-loading-row">
          <Skeleton width={44} height={44} radius={n === 2 ? 22 : 12} />
          <View style={styles.lines}>
            <Skeleton width={n === 1 ? '40%' : '34%'} height={12} />
            <Skeleton width={n === 0 ? '62%' : '46%'} height={10} />
          </View>
          <Skeleton width={28} height={8} radius={4} />
        </View>
      ))}
    </View>
  );
}

/** The coach chat's first load (pic-4): four bubbles, left and right. */
export function ChatThreadShapes() {
  return (
    <View style={styles.thread} accessible accessibilityLabel="Loading messages" testID="coach-chat-loading">
      <View style={styles.left}><Skeleton width="48%" height={44} radius={18} /></View>
      <View style={styles.right}><Skeleton width="38%" height={44} radius={18} /></View>
      <View style={styles.left}><Skeleton width="62%" height={56} radius={18} /></View>
      <View style={styles.right}><Skeleton width="44%" height={44} radius={18} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[2] },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  lines: { flex: 1, gap: 6 },
  list: { gap: groupSpace.betweenCards },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginHorizontal: space[4], paddingHorizontal: space[3], minHeight: 72 },
  thread: { flex: 1, paddingHorizontal: space[4], paddingVertical: space[3], gap: space[3] },
  left: { alignItems: 'flex-start' },
  right: { alignItems: 'flex-end' },
});
