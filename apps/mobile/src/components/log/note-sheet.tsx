import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, TextField } from '@/components/ui';
import { SheetHeader } from '@/components/ui/nav-buttons';
import { closeAsking } from '@/lib/use-discard-guard';
import { contentMaxWidth, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { formNoteBox } from '@/components/ui/painter-logger';

const NOTE_MAX = 500;

/**
 * Write or clear the client's note on an exercise (up to 500 characters). Logger v2 (its Notes tab) also passes the
 * past session's notes for the exercise and its own wording ("Notes", "Note for Luis today").
 */
export function NoteSheet({
  exerciseName,
  initial,
  onSave,
  onClose,
  past,
  title,
  label = 'Your note',
  sans = false,
}: {
  /** Null hides the sheet. */
  exerciseName: string | null;
  initial: string;
  onSave: (note: string | null) => void;
  onClose: () => void;
  /** Logger v2: earlier notes on this exercise, shown above the box ("You · Sun 29 Nov"); undefined shows none. */
  past?: ReadonlyArray<{ who: string; text: string }>;
  /** The sheet's title; default "Note · <exercise>". */
  title?: string;
  /** The box's label. */
  label?: string;
  /** Logger v2: the sans sheet title (as its History sheet). */
  sans?: boolean;
}) {
  const { space, text, radius, scheme } = useTheme();
  const noteBox = formNoteBox(scheme);
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial, exerciseName]);

  const dirty = draft.trim() !== initial.trim();
  const close = () => closeAsking(dirty, onClose);

  return (
    <Modal visible={exerciseName !== null} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={close}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        {/* Scrolls (with room for the keyboard), so Save stays reachable on a small phone under long past notes. */}
        <ScrollView
          testID="note-scroll"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[styles.column, { padding: space[4], gap: space[4] }]}
        >
          <SheetHeader title={title ?? `Note · ${exerciseName ?? ''}`} closeTestID="note-cancel" onClose={close} sans={sans} />
          {past?.map((n, i) => (
            <View key={i} testID={`note-past-${i}`} style={[noteBox.box, { borderRadius: radius.input, padding: space[3], gap: space[1] }]}>
              <Text style={[text('caption'), noteBox.who]}>{n.who}</Text>
              <Text style={text('body')}>{n.text}</Text>
            </View>
          ))}
          <TextField
            label={label}
            testID="note-input"
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={NOTE_MAX}
            autoFocus
            hint={`${draft.length} / ${NOTE_MAX}`}
          />
          <Button
            testID="note-save"
            title="Save note"
            onPress={() => {
              const t = draft.trim();
              onSave(t === '' ? null : t);
            }}
          />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
});
