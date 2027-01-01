// "Share to community" on the recap's trail card (share-v2 drawing): a confirm sheet with the card, an optional
// caption and Post. Nothing is sent until Post. The card goes up as an ordinary photo post through the existing
// community flow (createPost: same upload, same RPC, same checks); no new card kind, no new database access.
// Hidden when the client has no community.
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, PixelRatio, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import { BottomSheet, Button, ErrorText, SheetScrollView } from '@/components/ui';
import { useKeyboardHeight } from '@/components/food/shopping-parts';
import { sheetMaxHeight } from '@/components/log-v2/history-sheet';
import { CloseButton } from '@/components/ui/nav-buttons';
import { bottomSheetStyle } from '@/components/ui/painter-logger';
import { createPost } from '@/lib/community-api';
import { preparePhoto } from '@/lib/community-photo';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { useSession } from '@/lib/session';
import { useCommunity } from '@/lib/use-community';
import { readShared, saveShared } from '@/lib/year-recap-api';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import type { RecapInk } from '@/theme/year-recap-colours';

const CAPTION_MAX = 500;

/** `preview(width)` draws the trail card at that width; the picture posted is that card only, not the story frame. */
export function ShareToCommunity({ year, ink, preview }: { year: number; ink: RecapInk; preview: (width: number) => ReactNode }) {
  const { community } = useCommunity();
  const userId = useSession().session?.user.id ?? null;
  const { text, colors, scheme, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const keyboardNow = useRef(0);
  keyboardNow.current = keyboard;
  const [open, setOpen] = useState(false);
  const [shared, setShared] = useState(false);
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [failed, setFailed] = useState(false);
  // One id per post, made once: Post again after a failure never posts twice.
  const [postId] = useState(() => randomUUID());
  const cardRef = useRef<HostInstance>(null);
  const size = useRef({ width: 0, height: 0 });

  useEffect(() => {
    if (userId) void readShared(userId, year).then(setShared);
  }, [userId, year]);

  if (!community || !userId) return null;

  const post = async () => {
    setFailed(false);
    setPosting(true);
    try {
      // The preview is hidden while the keyboard is up: close it and let the full-size card come back before the picture.
      if (keyboardNow.current > 0) {
        Keyboard.dismiss();
        await settle(() => keyboardNow.current === 0 && cardRef.current !== null);
      }
      const px = PixelRatio.get();
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      const photo = await preparePhoto({ uri, width: Math.round(size.current.width * px), height: Math.round(size.current.height * px) });
      await createPost({ postId, community, body: caption.trim(), card: null, photos: [photo] });
      await saveShared(userId, year).catch(() => {});
      setShared(true);
      setOpen(false);
    } catch {
      // The sheet stays open with the caption kept; same words as a failed New post.
      setFailed(true);
    } finally {
      setPosting(false);
    }
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={shared}
        style={[styles.button, shared ? { backgroundColor: ink.chip, borderColor: 'transparent' } : { borderColor: ink.text, backgroundColor: ink.chip }]}
        accessibilityRole="button"
        accessibilityState={{ disabled: shared }}
        testID="year-recap-share-community"
      >
        {shared ? null : <PersonIcon color={ink.text} />}
        <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[styles.buttonText, { color: shared ? ink.text2 : ink.text }]}>
          {shared ? '✓ Shared to community' : 'Share to community'}
        </Text>
      </Pressable>
      <BottomSheet
        visible={open}
        onClose={() => (posting ? undefined : setOpen(false))}
        sheetStyle={[bottomSheetStyle(scheme), { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, maxHeight: sheetMaxHeight(height, insets.top), padding: space[6], paddingBottom: insets.bottom + space[4] }]}
      >
        {/* Like the app's other sheets (useKeyboardHeight): padded by the keyboard so the caption and Post stay above it
            on iOS and Android; only the card preview shrinks and scrolls. */}
        <View style={[styles.column, { gap: space[4], paddingBottom: Math.max(0, keyboard - insets.bottom) }]}>
          <View style={[styles.row, { gap: space[2] }]}>
            <Text style={[text('screenTitle'), styles.flex]} maxFontSizeMultiplier={TITLE_MAX_SCALE} accessibilityRole="header">
              Share to community
            </Text>
            <CloseButton testID="year-recap-share-cancel" onPress={() => setOpen(false)} />
          </View>
          {/* Everything but Post scrolls, so Post stays in reach at any text size; a drag or the Done key closes the keyboard. */}
          <SheetScrollView
            style={styles.column}
            contentContainerStyle={{ gap: space[4] }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            showsVerticalScrollIndicator={false}
          >
            {/* Hidden while typing, so the caption, the note and Post all fit above the keyboard (small iPhones too). */}
            {keyboard > 0 ? null : (
              <View
                ref={cardRef}
                collapsable={false}
                style={styles.preview}
                onLayout={(e) => {
                  size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height };
                }}
              >
                {preview(230)}
              </View>
            )}
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Add a caption (optional)"
              placeholderTextColor={colors.inkMuted}
              multiline
              maxLength={CAPTION_MAX}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              maxFontSizeMultiplier={TITLE_MAX_SCALE}
              style={[text('body'), styles.caption, { borderColor: colors.borderStrong, borderRadius: radius.input, color: colors.ink }]}
              accessibilityLabel="Caption, optional"
            />
            {failed ? <ErrorText testID="year-recap-share-error" code="post_save_failed" /> : null}
            <Text style={[text('caption'), styles.center]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              Only your coach’s group sees this
            </Text>
          </SheetScrollView>
          <Button title="Post" maxFontScale={TITLE_MAX_SCALE} onPress={() => void post()} busy={posting} testID="year-recap-share-post" />
        </View>
      </BottomSheet>
    </>
  );
}

/** Waits (up to a second) until `ready`, then two frames so the layout is drawn. */
async function settle(ready: () => boolean): Promise<void> {
  for (let waited = 0; waited < 1000 && !ready(); waited += 50) await new Promise((r) => setTimeout(r, 50));
  for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
}

/** The outline person in front of "Share to community" (share-v2). */
function PersonIcon({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={2} />
      <Path d="M4 21c0-4.2 3.6-7 8-7s8 2.8 8 7" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'stretch', minHeight: 48, borderRadius: 999, borderWidth: 1.5, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  buttonText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 15, textAlign: 'center', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  column: { flexShrink: 1 },
  preview: { alignSelf: 'center' },
  caption: { minHeight: 84, borderWidth: 1.5, padding: 12, textAlignVertical: 'top' },
  center: { textAlign: 'center' },
});
