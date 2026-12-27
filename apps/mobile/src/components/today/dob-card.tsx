import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { Card } from '@/components/ui/card';
import { CloseIcon } from '@/components/ui/icons';
import { AddPill } from '@/components/ui/kit-parts';
import { dismissDobCard, readDobCardDismissed, useMyBirthDate } from '@/lib/birth-date-api';
import { wrapWhenLarge } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "Add your date of birth" (age gate, 8 Dec 2026): a one-time strip on Today for clients who joined before dates of
 * birth were asked. Add opens Profile › Date of birth; × puts it away for good on this phone. Gone once a date is saved.
 */
export function DobCard({ userId, required = false }: {
  userId: string;
  /**
   * The account joined without a date of birth (dob_pending: an app binary from before the age gate): no ×, the card
   * stays until a date is saved. TODO: remove with accept-invite's fallback once the minimum binary has the form.
   */
  required?: boolean;
}) {
  const { text, space } = useTheme();
  const large = useLargeText();
  const router = useRouter();
  const dob = useMyBirthDate(userId);
  // undefined until read from the phone, so the card never flashes.
  const [dismissed, setDismissed] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void readDobCardDismissed(userId).then((v) => alive && setDismissed(v));
    return () => {
      alive = false;
    };
  }, [userId]);

  if (dob !== null || (!required && dismissed !== false)) return null;

  return (
    <Card variant="row" testID="dob-card" style={[{ paddingRight: space[1], gap: space[3] }, wrapWhenLarge(large)]}>
      <Text style={[text('body'), styles.line, large && styles.lineLarge]}>Add your date of birth</Text>
      <AddPill testID="dob-card-add" label="Add" accessibilityLabel="Add your date of birth" onPress={() => router.push('/date-of-birth')} />
      {required ? null : (
      <Pressable
        testID="dob-card-dismiss"
        onPress={() => {
          setDismissed(true);
          dismissDobCard(userId);
        }}
        accessibilityRole="button"
        accessibilityLabel="Not now"
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <CloseIcon color={palette.text2} />
      </Pressable>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  line: { flex: 1, fontSize: 14, fontFamily: fontFamilyFor('sans', 700) },
  /** At large text the words take the whole line; Add and × go under them. */
  lineLarge: { flexGrow: 1, flexShrink: 0, flexBasis: '100%' },
  close: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: pressedOpacity },
});
