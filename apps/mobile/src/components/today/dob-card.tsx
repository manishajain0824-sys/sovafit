import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { CloseIcon } from '@/components/ui/icons';
import { dismissDobCard, readDobCardDismissed, useMyBirthDate } from '@/lib/birth-date-api';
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
  const { text, space, lift } = useTheme();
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
    <View testID="dob-card" style={[styles.banner, lift(), { paddingLeft: space[3.5], paddingRight: space[1], paddingVertical: space[2], gap: space[3] }]}>
      <Text style={[text('body'), styles.line]}>Add your date of birth</Text>
      <Pressable
        testID="dob-card-add"
        onPress={() => router.push('/date-of-birth')}
        accessibilityRole="button"
        accessibilityLabel="Add your date of birth"
        style={({ pressed }) => [styles.add, { paddingHorizontal: space[3.5] }, pressed && styles.pressed]}
      >
        <Text style={[text('sectionHeading'), styles.addText]}>Add</Text>
      </Pressable>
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
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: palette.card },
  line: { flex: 1, fontSize: 14, fontFamily: fontFamilyFor('sans', 700) },
  add: {
    minHeight: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    borderWidth: 1.5,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { fontSize: 14 },
  close: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: pressedOpacity },
});
