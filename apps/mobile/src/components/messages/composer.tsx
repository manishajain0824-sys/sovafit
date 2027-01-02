import { selectionProps } from '../../theme/selection';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { cardLevels, shadow } from '@caltracker/design-tokens';
import { MAX_PHOTOS, MESSAGE_BODY_MAX, bodyTooLong, editSaveState, keptAsNewMessage, type ErrorCode } from '@caltracker/shared';
import { CameraIcon } from '@/components/coach/icons';
import { ReplyStrip } from '@/components/messages/quote-box';
import { ErrorText } from '@/components/ui';
import { CloseIcon } from '@/components/ui/icons';
import { MenuIcon } from '@/components/ui/menu-sheet';
import { litBubbleStyle, sendButtonStyle } from '@/components/ui/painter-coach';
import { CHAT_SCALE, isLargeText } from '@/lib/chat-format';
import { PhotoError, compressPhoto } from '@/lib/compress-photo';
import { PhotoTooBigError } from '@/lib/progress-photos-logic';
import type { OutboxPhoto } from '@/lib/outbox';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, radius, space, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import type { ShownError } from '@/lib/error-shown';
import type { QuoteView } from '@/lib/reply-logic';

/** A message of mine open in the write box (chat actions, pictures edit-1 and rare-1). */
export type ComposerEdit = {
  /** The message; a new id starts a new edit. */
  id: string;
  original: string;
  /** "The photo stays as it is." under the heading, for a photo's words. */
  note?: string | undefined;
  /** When the 15 minutes end, on the phone's clock (the server decides in the end). */
  endsAt: number;
  saving: boolean;
  /** Why the last Save was refused, shown above the box. No connection shows the chat's own banner instead. */
  failed: ErrorCode | null;
  onSave: (body: string) => void;
  onCancel: () => void;
};

/** The send arrow (chat polish drawing). */
function SendArrow({ color }: { color: string | undefined }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M21 3L10 14" />
      <Path d="M21 3l-6.5 18-4.5-7-7-4.5z" />
    </Svg>
  );
}

/**
 * The reply box: the camera button (up to 4 photos, or `maxPhotos`,
 * shrunk on the phone, shown as removable thumbnails), the text box and the round send arrow.
 */
export function Composer({ onSend, placeholder = 'Write a message', maxPhotos = MAX_PHOTOS, compress = compressPhoto, coachTask = true, edit = null, notice = null, reply = null }: {
  onSend: (draft: { body: string; photos: OutboxPhoto[] }) => void;
  placeholder?: string;
  maxPhotos?: number;
  /** How a picked photo is shrunk (group chats have a smaller file limit). */
  compress?: (source: { uri: string; width: number; height: number }) => Promise<OutboxPhoto>;
  /** Count this as "message the coach" (not in group chats). */
  coachTask?: boolean;
  /** Set while one of my messages is being edited: its words are in the box and the arrow becomes Save. */
  edit?: ComposerEdit | null;
  /**
   * The message being edited was deleted or removed meanwhile (rule H): this line shows, and the words typed stay in
   * the box as a new message. It goes with the next send.
   */
  notice?: string | null;
  /** The message being answered: the strip over the box. */
  reply?: { quote: QuoteView; onCancel: () => void } | null;
}) {
  const { text, caret, scheme } = useTheme();
  const [body, setBody] = useState('');
  // Starts when the client begins typing, so opening the Coach tab is not counted as a message given up.
  const completeMessage = useAnalyticsTask('message_coach', coachTask && !edit && body.trim().length > 0);
  // The new message's photos. They are only hidden during an edit, never moved: one still being shrunk when Edit
  // starts lands here and is back with the others when the edit ends.
  const [photos, setPhotos] = useState<OutboxPhoto[]>([]);
  // The words being written before the edit began: they come back when the edit ends.
  const [aside, setAside] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const nextEditId = edit?.id ?? null;
  // The edit began, moved to another message, or ended: the box follows in the same render (no flash of old words).
  if (nextEditId !== editId) {
    setEditId(nextEditId);
    setOver(edit ? edit.endsAt <= Date.now() : false);
    const before = aside ?? body;
    if (edit) {
      setAside(before);
      setBody(edit.original);
    } else {
      // Removed while editing: the typed words stay, as a new message, with what was written before after them.
      setBody(notice ? keptAsNewMessage(body, before) : before);
      setAside(null);
    }
  }
  // Save turns off the moment the 15 minutes end (picture rare-1 "Time ran out while editing").
  const endsAt = edit?.endsAt ?? null;
  useEffect(() => {
    if (endsAt === null) return;
    // Also when the server says the time is up (the hook then sets endsAt to 0): at once.
    const timer = setTimeout(() => setOver(true), Math.max(0, endsAt - Date.now()));
    return () => clearTimeout(timer);
  }, [endsAt, editId]);
  // Editing starts with the keyboard up and the words ready to change (picture edit-1).
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (editId !== null) input.current?.focus();
  }, [editId]);
  // A reply starts with the keyboard up.
  const replyId = reply?.quote.replyToId ?? null;
  useEffect(() => {
    if (replyId !== null) input.current?.focus();
  }, [replyId]);
  const saveState = edit ? editSaveState({ original: edit.original, draft: body, saving: edit.saving, leftMs: over ? 0 : 1 }) : null;
  const editError: ErrorCode | null = edit ? (saveState === 'over' ? 'message_edit_too_late' : edit.failed) : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  // Words kept from an edit whose message went can be longer than a message may be: none are cut, Send waits.
  const tooLong = bodyTooLong(body);
  const canSend = !busy && !tooLong && (body.trim() !== '' || photos.length > 0);
  const save = sendButtonStyle(saveState === 'ok', scheme);
  // Flat and muted with nothing to send, primary with shadow once there is.
  const arrow = sendButtonStyle(canSend, scheme);
  const edge = cardLevels[scheme].edge;
  const card = { backgroundColor: palette.card, borderColor: edge, boxShadow: shadow.sm[scheme] };
  const { fontScale } = useWindowDimensions();
  // At the largest text the box holds a few letters: a short placeholder, the full one still read out.
  const large = isLargeText(fontScale);
  const shown = large ? 'Message …' : placeholder;

  async function pick() {
    const room = maxPhotos - photos.length;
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
      for (const a of picked) done.push(await compress({ uri: a.uri, width: a.width, height: a.height }));
      setPhotos((prev) => [...prev, ...done].slice(0, maxPhotos));
      if (res.assets.length > room) setError({ code: 'message_photo_limit', ...(maxPhotos !== MAX_PHOTOS ? { text: `You can add up to ${maxPhotos} photos to a message.` } : {}) });
    } catch (e) {
      setError(
        e instanceof PhotoTooBigError
          ? { code: 'photo_unusable', text: 'That photo is too large. Please choose a smaller one.' }
          : e instanceof PhotoError ? { code: 'photo_unusable', text: e.message } : { code: 'photo_prepare_failed' },
      );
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

  return (
    <View style={styles.wrap}>
      {edit ? (
        <View style={styles.editBar} testID="edit-bar">
          <View style={[styles.editLine, litBubbleStyle(scheme).borderColor ? { backgroundColor: litBubbleStyle(scheme).borderColor } : null]} />
          <MenuIcon name="pencil" color={palette.text} />
          <View style={styles.editWords}>
            <Text style={[text('body'), styles.editTitle]} accessibilityRole="header">Edit message</Text>
            {edit.note ? <Text style={text('caption')}>{edit.note}</Text> : null}
          </View>
          <Pressable testID="edit-cancel" accessibilityRole="button" accessibilityLabel="Cancel editing" onPress={edit.onCancel} hitSlop={space[2.5]} style={({ pressed }) => [styles.editCancel, pressed && { opacity: pressedOpacity }]}>
            <CloseIcon size={14} color={palette.text} />
          </Pressable>
        </View>
      ) : null}
      {editError ? <ErrorText code={editError} /> : null}
      {!edit && notice ? <ErrorText code="message_gone">{notice}</ErrorText> : null}
      {!edit && tooLong ? <ErrorText code="message_too_long" /> : null}
      {!edit && photos.length > 0 ? (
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
      {!edit && reply ? <ReplyStrip quote={reply.quote} onCancel={reply.onCancel} /> : null}
      <View style={styles.row}>
        {edit ? null : (
        <Pressable
          testID="coach-photo-button"
          accessibilityRole="button"
          accessibilityLabel="Add photos"
          disabled={busy || photos.length >= maxPhotos}
          onPress={() => void pick()}
          hitSlop={3}
          style={({ pressed }) => [styles.photoButton, card, (busy || photos.length >= maxPhotos) && styles.disabled, pressed && { opacity: pressedOpacity }]}
        >
          <CameraIcon size={22} />
        </Pressable>
        )}
        <TextInput
          ref={input}
          selectionColor={caret}
          {...selectionProps}
          testID="coach-composer-input"
          // VoiceOver reads the placeholder ("Message Luca") while the box is empty; once typed, the same words become
          // the label, so it is said once either way.
          accessibilityLabel={edit ? 'Edit message' : body === '' && !large ? undefined : placeholder}
          placeholder={shown}
          maxFontSizeMultiplier={CHAT_SCALE.words}
          placeholderTextColor={palette.text2}
          multiline
          // Lifted only while the box is already over the limit, so the box never cuts the kept words itself.
          maxLength={tooLong ? undefined : MESSAGE_BODY_MAX}
          value={body}
          onChangeText={setBody}
          // Words typed after Save would vanish when the save comes back: the box waits for the answer.
          editable={!edit?.saving}
          style={[text('body'), styles.input, large && styles.inputLarge, { boxShadow: shadow.sm[scheme] }]}
        />
        {edit ? (
          <Pressable
            testID="edit-save"
            accessibilityRole="button"
            accessibilityLabel="Save"
            accessibilityState={{ disabled: saveState !== 'ok', busy: edit.saving }}
            disabled={saveState !== 'ok'}
            onPress={() => edit.onSave(body)}
            style={({ pressed }) => [styles.save, save.box, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), save.text]}>Save</Text>
          </Pressable>
        ) : (
        <Pressable
          testID="coach-send"
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={submit}
          hitSlop={3}
          style={({ pressed }) => [styles.send, { borderColor: canSend ? arrow.box.backgroundColor : edge }, arrow.box, pressed && { opacity: pressedOpacity }]}
        >
          <SendArrow color={arrow.text.color as string | undefined} />
        </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2], paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  photoButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    maxHeight: 132,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.card,
    color: palette.text,
    fontSize: 16,
    lineHeight: 20,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
  },
  inputLarge: { borderRadius: 33, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 8, maxHeight: 176 },
  send: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  // Save while editing. Main action = filled primary; flat and muted while there is nothing to save (sendButtonStyle).
  save: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: space[4],
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.6 },
  editBar: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], minHeight: 44 },
  editLine: { alignSelf: 'stretch', width: 3, borderRadius: 2 },
  editWords: { flex: 1 },
  editTitle: { fontFamily: fontFamilyFor('sans', 800) },
  editCancel: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  thumbs: { flexDirection: 'row', gap: space[2] },
  thumb: { width: 64, height: 64 },
  thumbImage: { width: 64, height: 64, borderRadius: radius.input, backgroundColor: palette.fill },
  remove: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: palette.ink, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: white, lineHeight: 16 },
});
