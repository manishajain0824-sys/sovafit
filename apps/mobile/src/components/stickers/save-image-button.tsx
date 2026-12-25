import { Button } from '@/components/ui';

/** "Save image" under a sticker: says "Saving…" with the small spinner until the save has finished, and ignores taps meanwhile. */
export function SaveImageButton({ saving, onSave, testID }: { saving: boolean; onSave: () => void; testID: string }) {
  return <Button variant="secondary" title={saving ? 'Saving…' : 'Save image'} testID={testID} busy={saving} onPress={() => (saving ? undefined : onSave())} />;
}
