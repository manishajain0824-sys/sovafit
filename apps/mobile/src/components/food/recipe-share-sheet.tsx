import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { Button, ErrorText } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { SheetHeader } from '@/components/ui/nav-buttons';
import { PeopleIcon } from '@/components/coach/icons';
import { accentTint } from '@/lib/recipe-look';
import { useLargeText } from '@/lib/use-large-text';
import { SHARE_SHEET, SHARE_TITLE } from '@/lib/recipe-share-logic';
import { contentMaxWidth, palette, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { InfoIcon, ShareIcon, TickMark } from './icons';
import { useKeyboardHeight } from './shopping-parts';

/** The post's words: share_community_recipe refuses more. */
const WORDS_MAX = 2000;
/** The keyboard's slide takes about a quarter of a second. */
const KEYBOARD_SETTLE_MS = 350;

/**
 * Who sees it and what they see, before anything is shared (drawings 2, 32, 41, 43). The words scroll and Share stays
 * below them; on an iPad it is a centred dialog.
 */
export function RecipeShareSheet({ visible, hasPhoto, busy, error, onShare, onClose }: { visible: boolean; hasPhoto: boolean; busy: boolean; error: string | null; onShare: (words: string) => void; onClose: () => void }) {
  const large = useLargeText();
  const { scheme, colors } = useTheme();
  const keyboard = useKeyboardHeight();
  const pad = Platform.OS === 'ios' && Platform.isPad;
  const [words, setWords] = useState('');
  useEffect(() => {
    if (visible) setWords('');
  }, [visible]);
  // The words box is last in the scroll: once the keyboard has shrunk the sheet, bring it back into view.
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (keyboard === 0) return;
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), KEYBOARD_SETTLE_MS);
    return () => clearTimeout(t);
  }, [keyboard]);

  const card = (
    <>
      <View style={styles.head}>
        <SheetHeader title={SHARE_TITLE} onClose={onClose} closeTestID="share-sheet-close" />
      </View>
      <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" testID="share-sheet-scroll">
        <Text style={foodText.overline} accessibilityRole="header">
          {SHARE_SHEET.whoLabel}
        </Text>
        <View style={[styles.group, styles.who]}>
          {large ? null : (
            <View style={styles.tile}>
              <PeopleIcon size={20} color={colors.primary} />
            </View>
          )}
          <View style={styles.flex}>
            <Text style={font(800, 14)}>{SHARE_SHEET.who}</Text>
            <Text style={[font(500, 13), foodText.muted]}>{SHARE_SHEET.whoMore}</Text>
          </View>
        </View>
        <Text style={foodText.overline} accessibilityRole="header">
          {SHARE_SHEET.whatLabel}
        </Text>
        <View style={[styles.group, styles.list]}>
          {SHARE_SHEET.what.map((line, i) => (
            <View key={line} style={[styles.item, i > 0 && styles.rule]}>
              {large ? null : (
                <View style={styles.tick}>
                  <TickMark size={12} color={palette.successText} />
                </View>
              )}
              <View style={[styles.flex, styles.itemWords, large && styles.itemStacked]}>
                <Text style={font(800, 13)}>{line}</Text>
                {line === SHARE_SHEET.photoLine && !hasPhoto ? <Text style={[font(500, 13), foodText.muted]}>{SHARE_SHEET.noPhoto}</Text> : null}
              </View>
            </View>
          ))}
        </View>
        <View style={[styles.keep, accentTint(scheme, colors, 0.11)]}>
          <Text style={font(700, 13)}>{SHARE_SHEET.keep}</Text>
        </View>
        <Text style={[font(500, 13), foodText.muted]}>{SHARE_SHEET.notShared}</Text>
        <Text style={foodText.overline}>{SHARE_SHEET.wordsLabel}</Text>
        <TextInput
          testID="share-sheet-words"
          accessibilityLabel={SHARE_SHEET.wordsLabel}
          placeholder={SHARE_SHEET.wordsHint}
          placeholderTextColor={palette.text2}
          value={words}
          onChangeText={setWords}
          maxLength={WORDS_MAX}
          multiline
          style={[font(500, 15), styles.input]}
        />
      </ScrollView>
      <View style={styles.foot}>
        {error ? (
          <ErrorText testID="share-sheet-error" code="recipe_share_failed" icon={<InfoIcon size={18} color={palette.error} />}>
            {error}
          </ErrorText>
        ) : null}
        <Button testID="share-sheet-share" title={error ? SHARE_SHEET.retry : SHARE_SHEET.share} onPress={() => onShare(words)} busy={busy} icon={(color) => <ShareIcon size={18} color={color} />} iconBefore />
      </View>
    </>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} floating={pad} dragToDismiss={pad ? false : 'handle'} sheetTestID="share-sheet" bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      {pad ? (
        <View style={[styles.centre, { paddingBottom: keyboard }]} pointerEvents="box-none">
          <View style={styles.dialog} testID="share-sheet-dialog">
            {card}
          </View>
        </View>
      ) : (
        <View style={[styles.shrink, { paddingBottom: keyboard }]}>
          <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
          <View style={styles.column}>{card}</View>
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { maxHeight: '92%', backgroundColor: sheetFill, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 12, paddingHorizontal: 12 },
  shrink: { flexShrink: 1 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 8, flexShrink: 1 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: contentMaxWidth, maxHeight: '100%', gap: 8, padding: 16, borderRadius: 26, backgroundColor: sheetFill },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 8 },
  head: { paddingHorizontal: 4 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 8, paddingBottom: 4 },
  flex: { flex: 1 },
  group: { backgroundColor: palette.card, borderRadius: 16, borderWidth: 1, borderColor: palette.divider },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  tile: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 14 },
  item: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rule: { borderTopWidth: 1, borderColor: palette.divider },
  itemWords: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  tick: { width: 18, height: 18, borderRadius: 9, backgroundColor: palette.successBg, alignItems: 'center', justifyContent: 'center' },
  keep: { borderRadius: 14, padding: 12 },
  input: { minHeight: 48, maxHeight: 120, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, paddingHorizontal: 14, paddingVertical: 12 },
  foot: { gap: 8, borderTopWidth: 1, borderColor: palette.divider, paddingTop: 12 },
});
