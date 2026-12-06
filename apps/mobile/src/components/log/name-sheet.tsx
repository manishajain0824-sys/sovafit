// The blank workout's name step ("Build my own"), used inside the Swap / Log a workout sheet.
import { Text } from 'react-native';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/use-theme';

const NAME_MAX = 100;
export const DEFAULT_UNPLANNED_NAME = 'Workout';

/** True once the client typed a name of their own (closing then asks first). */
export const nameDirty = (draft: string) => draft.trim() !== DEFAULT_UNPLANNED_NAME && draft.trim() !== '';

/** The blank workout's name field and Start, in the Swap / Log a workout sheet's "Build my own" step. */
export function NameForm({
  draft,
  onChange,
  busy,
  onStart,
}: {
  draft: string;
  onChange: (name: string) => void;
  busy: boolean;
  onStart: (name: string) => void;
}) {
  const { text } = useTheme();
  return (
    <>
      <Text style={text('body')}>A blank workout: add the exercises as you go.</Text>
      <TextField
        label="Workout name"
        testID="unplanned-name"
        value={draft}
        onChangeText={onChange}
        maxLength={NAME_MAX}
        autoFocus
        selectTextOnFocus
        returnKeyType="go"
        onSubmitEditing={() => onStart(draft.trim() || DEFAULT_UNPLANNED_NAME)}
      />
      <Button testID="unplanned-start" title="Start workout" busy={busy} onPress={() => onStart(draft.trim() || DEFAULT_UNPLANNED_NAME)} />
    </>
  );
}
