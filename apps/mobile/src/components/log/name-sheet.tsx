// The blank workout's name step ("Build my own"), used inside the Swap / Log a workout sheet, and for a coming rest day
// (then it is only named and put on the day: nothing starts).
import { Text } from 'react-native';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/use-theme';

const NAME_MAX = 100;
export const DEFAULT_UNPLANNED_NAME = 'Workout';
/** The name offered for a coming day (approved 24 Dec 2026). */
export const DEFAULT_ADDED_NAME = 'My workout';

/** True once the client typed a name of their own (closing then asks first). */
export const nameDirty = (draft: string, fallback: string = DEFAULT_UNPLANNED_NAME) => draft.trim() !== fallback && draft.trim() !== '';

/** The blank workout's name field and its button, in the sheet's "Build my own" step. */
export function NameForm({
  draft,
  onChange,
  busy,
  onStart,
  intro = 'A blank workout: add the exercises as you go.',
  button = 'Start workout',
  fallback = DEFAULT_UNPLANNED_NAME,
}: {
  draft: string;
  onChange: (name: string) => void;
  busy: boolean;
  onStart: (name: string) => void;
  intro?: string;
  button?: string;
  /** The name used when the field is left empty. */
  fallback?: string;
}) {
  const { text } = useTheme();
  const submit = () => onStart(draft.trim() || fallback);
  return (
    <>
      <Text style={text('body')}>{intro}</Text>
      <TextField
        label="Workout name"
        testID="unplanned-name"
        value={draft}
        onChangeText={onChange}
        maxLength={NAME_MAX}
        autoFocus
        selectTextOnFocus
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button testID="unplanned-start" title={button} busy={busy} onPress={submit} />
    </>
  );
}
