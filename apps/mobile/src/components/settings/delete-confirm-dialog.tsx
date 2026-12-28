import type { ThemeName } from '@caltracker/design-tokens';
import { Pressable, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { deleteDialogStyle } from '@/components/ui/painter-account';
import { DELETE_CONFIRM_COPY } from '@/lib/delete-confirm';
import { useLargeText } from '@/lib/use-large-text';
import { pressedOpacity } from '@/theme/theme';

/**
 * Delete account's "Are you sure?" dialog (mockup frame c8): No first (the safe answer, and the one a screen reader reads
 * first), then "Yes, delete my account" in the error colour. The scrim does not close it; Android Back answers No.
 * Stateless: the screen owns `visible` and what each answer does (lib/delete-confirm.ts).
 */
export function DeleteConfirmDialog({ visible, scheme, onShow, onNo, onYes }: { visible: boolean; scheme: ThemeName; onShow: () => void; onNo: () => void; onYes: () => void }) {
  const s = deleteDialogStyle(scheme, useLargeText());
  return (
    <Modal visible={visible} transparent animationType="fade" onShow={onShow} onRequestClose={onNo}>
      <View style={s.scrim} testID="delete-confirm-scrim">
        <View style={s.card} accessibilityViewIsModal onAccessibilityEscape={onNo} testID="delete-confirm-dialog">
          <View style={s.body}>
            <Text style={s.title} accessibilityRole="header" testID="delete-confirm-title">
              {DELETE_CONFIRM_COPY.title}
            </Text>
            <Text style={s.message}>{DELETE_CONFIRM_COPY.body}</Text>
          </View>
          <View style={s.buttons}>
            <Pressable
              testID="delete-confirm-no"
              onPress={onNo}
              accessibilityRole="button"
              accessibilityLabel={DELETE_CONFIRM_COPY.no}
              style={({ pressed }) => [s.no, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={s.noText}>{DELETE_CONFIRM_COPY.no}</Text>
            </Pressable>
            <Pressable
              testID="delete-confirm-yes"
              onPress={onYes}
              accessibilityRole="button"
              accessibilityLabel={DELETE_CONFIRM_COPY.yes}
              style={({ pressed }) => [s.yes, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={s.yesText}>{DELETE_CONFIRM_COPY.yes}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
