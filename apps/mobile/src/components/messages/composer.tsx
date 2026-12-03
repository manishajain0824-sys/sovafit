import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { borderWidth } from '@caltracker/design-tokens';
import { MAX_PHOTOS } from '@caltracker/shared';
import { CameraIcon } from '@/components/coach/icons';
import { ErrorText } from '@/components/ui';
import { PhotoError, compressPhoto } from '@/lib/compress-photo';
import type { OutboxPhoto } from '@/lib/outbox';
import { inputFill, palette, pressedOpacity, radius, smallPrimary, space, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import type { ShownError } from '@/lib/error-shown';

const BODY_MAX = 4000;

/**
 * The reply box: one-tap quick replies (each sends its words as a message), then the camera button (up to 4 photos,
 * shrunk on the phone, shown as removable thumbnails), the text box and Send.
 */
export function Composer({ onSend, placeholder = 'Write a message', quickReplies = [] }: {
  onSend: (draft: { body: string; photos: OutboxPhoto[] }) => void;
  placeholder?: string;
  quickReplies?: readonly string[];
}) {
  const { text, darkRefresh, caret } = useTheme();
  const [body, setBody] = useState('');
  // Starts when the client begins typing, so opening the Coach tab is not counted as a message given up.
  const completeMessage = useAnalyticsTask('message_coach', body.trim().length > 0);
  const [photos, setPhotos] = useState<OutboxPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  const canSend = !busy && (body.trim() !== '' || photos.length > 0);

  async function pick() {
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return;
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 1,
    });
    if (res.canceled) return;
    setBusy(true);
    try {
      const picked = res.assets.slice(0, room);
      const done: OutboxPhoto[] = [];
      for (const a of picked) done.push(await compressPhoto({ uri: a.uri, width: a.width, height: a.height }));
      setPhotos((prev) => [...prev, ...done].slice(0, MAX_PHOTOS));
      if (res.assets.length > room) setError({ code: 'message_photo_limit' });
    } catch (e) {
      setError(e instanceof PhotoError ? { code: 'photo_unusable', text: e.message } : { code: 'photo_prepare_failed' });
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (!canSend) return;
    completeMessage();
    onSend({ body, photos });
    setBody('');
    setPhotos([]);
    setError(null);
  }

  function sendQuick(reply: string) {
    completeMessage();
    onSend({ body: reply, photos: [] });
  }

  return (
    <View>
      {quickReplies.length > 0 ? (
        <View style={styles.chips}>
          {quickReplies.map((reply) => (
            <Pressable
              key={reply}
              testID="coach-quick-reply"
              accessibilityRole="button"
              accessibilityLabel={reply}
              accessibilityHint="Sends this message"
              onPress={() => sendQuick(reply)}
              style={({ pressed }) => [styles.chip, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('sectionHeading'), styles.chipText]}>{reply}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    {/* A 1 pt line, not borderTopColor: iOS draws per-side border colours in the wrong theme after a re-render when
        the in-app Appearance differs from the phone's. */}
    <View style={styles.divider} />
    <View style={styles.wrap}>
      {photos.length > 0 ? (
        <View style={styles.thumbs}>
          {photos.map((p, i) => (
            <View key={p.id} style={styles.thumb}>
              <Image source={{ uri: p.thumbUri }} style={styles.thumbImage} accessibilityIgnoresInvertColors />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove photo ${i + 1}`}
                onPress={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                style={styles.remove}
                // Drawn 24 pt; the slop makes the target 44 pt.
                hitSlop={space[2.5]}
              >
                <Text style={[text('caption'), styles.removeText]}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
      <View style={styles.row}>
        <Pressable
          testID="coach-photo-button"
          accessibilityRole="button"
          accessibilityLabel="Add photos"
          disabled={busy || photos.length >= MAX_PHOTOS}
          onPress={() => void pick()}
          style={({ pressed }) => [styles.photoButton, (busy || photos.length >= MAX_PHOTOS) && styles.disabled, pressed && { opacity: pressedOpacity }]}
        >
          <CameraIcon />
        </Pressable>
        <TextInput
          selectionColor={caret}
          testID="coach-composer-input"
          // VoiceOver reads the placeholder ("Message Luca") while the box is empty; once typed, the same words become
          // the label, so it is said once either way.
          accessibilityLabel={body === '' ? undefined : placeholder}
          placeholder={placeholder}
          placeholderTextColor={palette.text2}
          multiline
          maxLength={BODY_MAX}
          value={body}
          onChangeText={setBody}
          style={[text('body'), styles.input]}
        />
        <Pressable
          testID="coach-send"
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={submit}
          style={({ pressed }) => [styles.send, !canSend && (darkRefresh ? styles.sendOff : styles.disabled), pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[text('button'), styles.sendText, darkRefresh && !canSend && styles.sendOffText]}>Send</Text>
        </Pressable>
      </View>
    </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingHorizontal: space[4], paddingBottom: space[2] },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space[3.5],
    borderRadius: radius.pill,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
  },
  chipText: { fontSize: 14 },
  wrap: { gap: space[2], paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: palette.bg },
  divider: { height: 1, backgroundColor: palette.divider },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  photoButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  input: {
    flex: 1,
    maxHeight: 132,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    backgroundColor: inputFill,
    color: palette.text,
    paddingHorizontal: space[3.5],
    paddingTop: space[3],
    paddingBottom: space[3],
  },
  // Main action = copper (UI rules §2.1); faded (50%) while there is nothing to send.
  send: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: space[4],
    borderRadius: 22,
    backgroundColor: smallPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: { color: palette.onPrimary },
  disabled: { opacity: 0.6 },
  // Dark-theme refresh: Send with nothing to send is the disabled style (chip charcoal, muted label), not faded copper.
  sendOff: { backgroundColor: palette.fill },
  sendOffText: { color: palette.text2 },
  thumbs: { flexDirection: 'row', gap: space[2] },
  thumb: { width: 64, height: 64 },
  thumbImage: { width: 64, height: 64, borderRadius: radius.input, backgroundColor: palette.fill },
  remove: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: palette.ink, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: white, lineHeight: 16 },
});
