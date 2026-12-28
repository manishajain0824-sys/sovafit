// The blank workout's name step ("Build my own"), used inside the Swap / Log a workout sheet, and for a coming rest day
// (then it is only named and put on the day: nothing starts).
import { useRef } from 'react';
import { Text, View } from 'react-native';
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
  onFieldTop,
}: {
  draft: string;
  onChange: (name: string) => void;
  busy: boolean;
  onStart: (name: string) => void;
  intro?: string;
  button?: string;
  /** The name used when the field is left empty. */
  fallback?: string;
  /** Where the box to type in starts, in the form around this one (large text: what to scroll to). */
  onFieldTop?: (y: number) => void;
}) {
  const { text } = useTheme();
  // The label and the box together, and the box alone: the box is the lower part.
  const at = useRef({ bottom: 0, box: 0 });
  const measured = (part: Partial<typeof at.current>) => {
    at.current = { ...at.current, ...part };
    if (at.current.bottom > 0 && at.current.box > 0) onFieldTop?.(at.current.bottom - at.current.box);
  };
  const submit = () => onStart(draft.trim() || fallback);
  return (
    <>
      <Text style={text('body')}>{intro}</Text>
      <View onLayout={(e) => measured({ bottom: e.nativeEvent.layout.y + e.nativeEvent.layout.height })}>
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
        onLayout={(e) => measured({ box: e.nativeEvent.layout.height })}
      />
      </View>
      <Button testID="unplanned-start" title={button} busy={busy} onPress={submit} />
    </>
  );
}
