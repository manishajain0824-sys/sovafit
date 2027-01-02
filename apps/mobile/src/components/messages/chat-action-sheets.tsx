import { selectionProps } from '../../theme/selection';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { DELETE_ASK_BUTTON, DELETE_ASK_TITLE, type ReactedPerson } from '@caltracker/shared';
import { Modal } from '@/components/ui/app-modal';
import { KitAccentEdge } from '@/components/ui/accent-edge';
import { BottomSheet, SheetScrollView } from '@/components/ui/bottom-sheet';
import { bigButtonStyle } from '@/components/ui/painter-coach';
import { floatingTrayStyle } from '@/components/ui/painter-community';
import { grabBar, sheetDivider, sheetHeading, sheetNote, sheetSurface } from '@/components/ui/painter-sheet';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, radius, space, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Who reacted to a message (picture react-1): my own row first, a tap on it takes my reaction off. Null `list` closes
 * it; while it closes it keeps showing what it showed.
 */
export function WhoReactedSheet({ list, onTakeOff, onClose }: { list: { title: string; people: ReactedPerson[] } | null; onTakeOff: () => void; onClose: () => void }) {
  const { text, scheme } = useTheme();
  return (
    <BottomSheet visible={list !== null} onClose={onClose} dragToDismiss scrimLabel="Close" sheetStyle={[sheetSurface(scheme), styles.sheet]} sheetTestID="who-reacted">
      <View style={[grabBar(scheme), styles.grab]} />
      <Text style={styles.title} accessibilityRole="header">{list?.title ?? ''}</Text>
      <SheetScrollView style={styles.people} alwaysBounceVertical={false}>
        {(list?.people ?? []).map((p, i) => {
          const tappable = p.mine && p.note !== null;
          const row = (
            <View style={styles.person}>
              <View style={styles.avatar}>
                <Text style={text('caption')} maxFontSizeMultiplier={1.3}>{p.initials}</Text>
              </View>
              <View style={styles.name}>
                <Text style={sheetHeading(scheme)}>{p.name}</Text>
                {p.note ? <Text style={sheetNote(scheme)}>{p.note}</Text> : null}
              </View>
              <Text style={styles.emoji} maxFontSizeMultiplier={1.3}>{p.emoji}</Text>
            </View>
          );
          return (
            <View key={p.userId}>
              {i > 0 ? <View style={[styles.divider, { backgroundColor: sheetDivider(scheme) }]} /> : null}
              {tappable ? (
                <Pressable
                  testID="who-reacted-mine"
                  accessibilityRole="button"
                  accessibilityLabel={`You, ${p.reaction}. ${p.note}`}
                  onPress={onTakeOff}
                  style={({ pressed }) => pressed && { opacity: pressedOpacity }}
                >
                  {row}
                </Pressable>
              ) : (
                <View accessible accessibilityLabel={`${p.name}${p.note ? `, ${p.note}` : ''}, ${p.reaction}`}>{row}</View>
              )}
            </View>
          );
        })}
      </SheetScrollView>
    </BottomSheet>
  );
}

/**
 * "Delete this message?" (pictures delete-1, private-1): the buttons are full width, the red one on top. Null `line`
 * closes it. While the delete is on its way both buttons are off.
 */
export function DeleteAsk({ line, busy, onDelete, onClose, title = DELETE_ASK_TITLE, button = DELETE_ASK_BUTTON, accent = false }: { line: string | null; busy: boolean; onDelete: () => void; onClose: () => void; title?: string; button?: string; accent?: boolean }) {
  const { text, scheme } = useTheme();
  const cancel = bigButtonStyle('secondary', scheme);
  return (
    // Android back while the delete is on its way does nothing, like the two buttons.
    <Modal visible={line !== null} transparent animationType="fade" onRequestClose={busy ? () => undefined : onClose}>
      <View style={styles.center}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={busy ? undefined : onClose} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={[styles.box, accent && styles.clip, floatingTrayStyle(scheme)]} testID="delete-ask" accessibilityViewIsModal>
          {/* The curved line only on the group admin asks (drawn); Delete message keeps its approved look. */}
          {accent ? <KitAccentEdge /> : null}
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <Text style={text('body')}>{line ?? ''}</Text>
          <Pressable
            testID="delete-ask-yes"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={onDelete}
            style={({ pressed }) => [styles.button, styles.red, (pressed || busy) && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), styles.redLabel]}>{button}</Text>
          </Pressable>
          <Pressable
            testID="delete-ask-cancel"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onClose}
            style={({ pressed }) => [styles.button, cancel.face, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[text('button'), cancel.label]}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** "Group name" (picture 3): the name in a box, Save and Cancel. Null `initial` closes it. */
export function GroupNameAsk({ initial, busy, onSave, onClose }: { initial: string | null; busy: boolean; onSave: (name: string) => void; onClose: () => void }) {
  const { text, scheme, colors } = useTheme();
  const [name, setName] = useState('');
  useEffect(() => {
    if (initial !== null) setName(initial);
  }, [initial]);
  const cancel = bigButtonStyle('secondary', scheme);
  const save = bigButtonStyle('primary', scheme);
  const ok = name.trim() !== '' && name.trim().length <= 60 && name.trim() !== (initial ?? '').trim();
  return (
    <Modal visible={initial !== null} transparent animationType="fade" onRequestClose={busy ? () => undefined : onClose}>
      <View style={[styles.center, styles.top]}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={busy ? undefined : onClose} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={[styles.box, styles.clip, floatingTrayStyle(scheme)]} testID="group-name-ask" accessibilityViewIsModal>
          <KitAccentEdge />
          <Text style={styles.title} accessibilityRole="header">Group name</Text>
          <TextInput
            {...selectionProps}
            testID="group-name-input"
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={60}
            returnKeyType="done"
            accessibilityLabel="Group name"
            onSubmitEditing={() => ok && !busy && onSave(name.trim())}
            style={[text('body'), styles.input, { borderColor: colors.primary, color: colors.text, backgroundColor: colors.card }]}
          />
          <Pressable testID="group-name-save" accessibilityRole="button" accessibilityState={{ disabled: !ok || busy, busy }} disabled={!ok || busy} onPress={() => onSave(name.trim())} style={({ pressed }) => [styles.button, save.face, (!ok || busy) && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}>
            <Text style={[text('button'), save.label]}>Save</Text>
          </Pressable>
          <Pressable testID="group-name-cancel" accessibilityRole="button" disabled={busy} onPress={onClose} style={({ pressed }) => [styles.button, cancel.face, pressed && { opacity: pressedOpacity }]}>
            <Text style={[text('button'), cancel.label]}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  top: { justifyContent: 'flex-start', paddingTop: 110 },
  input: { minHeight: 48, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: space[3] },
  // The dialog and sheet heading of the pictures: the serif, 22 pt.
  title: { fontFamily: fontFamilyFor('serif', 700), fontSize: 22, lineHeight: 28, color: palette.text },
  sheet: { paddingHorizontal: space[4], paddingTop: space[2], gap: space[2], maxHeight: '70%' },
  grab: { alignSelf: 'center', marginBottom: space[2] },
  people: { flexGrow: 0 },
  person: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2] },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.line, backgroundColor: palette.card },
  name: { flex: 1 },
  emoji: { fontSize: 22 },
  divider: { height: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  scrim: { backgroundColor: palette.scrim },
  clip: { overflow: 'hidden' },
  box: { width: '100%', maxWidth: 420, gap: space[3], padding: space[6], borderRadius: radius.card, borderWidth: 1 },
  button: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[4], paddingVertical: space[2.5] },
  red: { backgroundColor: palette.error },
  redLabel: { color: white },
});
