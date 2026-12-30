import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useOnReturn } from '@/lib/use-on-return';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CoachAvatar } from '@/components/coach-avatar';
import { InfoHeader, InfoHero, InfoLinkRow, MediaCard } from '@/components/messages/chat-info';
import { ChatBackdrop } from '@/components/messages/chat-look';
import { useSignedUrls } from '@/components/messages/use-signed-urls';
import { COACH_CHAT_HREF, COACH_MEDIA_HREF, COACH_PROFILE_HREF, COACH_SEARCH_HREF, coachProfileHint } from '@/lib/coach-nav';
import { coachFirstName } from '@/lib/coach-tab';
import { useChatMedia } from '@/lib/use-chat-media';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMessages } from '@/lib/use-messages';
import { palette, space } from '@/theme/theme';

/** Chat info (drawing 2026-12-30), opened from the coach's name in the chat: Search, the chat's photos, the Coach screen. */
export default function CoachChatInfo() {
  const router = useRouter();
  const coach = useCoachProfile();
  const coachName = coach?.name.trim() || null;
  const conversationId = useMessages()?.conversationId ?? null;
  const media = useChatMedia(conversationId ? { kind: 'coach', id: conversationId } : null, { count: true });
  useOnReturn(media.reload);
  const thumbPaths = useMemo(() => media.photos.slice(0, 4).map((p) => p.thumbPath), [media.photos]);
  const urls = useSignedUrls(thumbPaths);

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <ChatBackdrop />
      <View style={styles.column}>
        <InfoHeader title="Chat info" backTestID="info-back" fallback={COACH_CHAT_HREF} />
        <ScrollView contentContainerStyle={styles.content}>
          <InfoHero
            avatar={<CoachAvatar name={coachName ?? 'Coach'} url={coach?.avatarUrl ?? null} size={72} />}
            title={coachName ?? 'Your coach'}
            titleTestID="info-name"
            sub="Your coach"
            onSearch={() => router.push(COACH_SEARCH_HREF)}
          />
          <MediaCard
            count={media.count?.count ?? 0}
            more={media.count?.more ?? false}
            ready={media.status !== 'loading'}
            thumbs={media.photos.slice(0, 4).map((p) => ({ key: p.key, url: urls[p.thumbPath] }))}
            onOpen={() => router.push(COACH_MEDIA_HREF)}
          />
          <InfoLinkRow label="Coach profile" hint={coachProfileHint(coachFirstName(coachName))} testID="info-coach-profile" onPress={() => router.push(COACH_PROFILE_HREF)} />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  content: { padding: space[4], gap: space[3] },
});
