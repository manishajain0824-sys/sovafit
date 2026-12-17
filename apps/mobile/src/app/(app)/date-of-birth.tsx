import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { UNDER_18_MESSAGE, birthDateFromParts, birthDateParts, localToday, type BirthDateParts, type ErrorCode } from '@caltracker/shared';
import { BirthDateFields } from '@/components/profile/birth-date-fields';
import { BackCircle } from '@/components/settings/settings-list';
import { Button, ErrorText, Screen } from '@/components/ui';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchMyBirthDate, saveMyBirthDate } from '@/lib/birth-date-api';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/use-theme';

/**
 * Profile › Date of birth (age gate, 8 Dec 2026), also opened from Today's "Add your date of birth" card. Day / Month /
 * Year boxes and Save. Only the client and their coach can see it; the coach sees the age on the client's page.
 */
export default function DateOfBirthScreen() {
  const { text, space } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [parts, setParts] = useState<BirthDateParts | null>(null);
  const [fieldError, setFieldError] = useState<ErrorCode | null>(null);
  const [saveError, setSaveError] = useState<ErrorCode | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchMyBirthDate(userId)
      .then((d) => alive && setParts(birthDateParts(d)))
      .catch(() => alive && setParts(birthDateParts(null)));
    return () => {
      alive = false;
    };
  }, [userId]);

  async function save() {
    if (!userId || !parts || saving) return;
    const birth = birthDateFromParts(parts, localToday());
    setSaveError(null);
    if (!birth.ok) {
      setFieldError(birth.reason === 'missing' ? 'dob_missing' : birth.reason === 'under_18' ? 'dob_under_18' : 'dob_invalid');
      return;
    }
    setFieldError(null);
    setSaving(true);
    const result = await saveMyBirthDate(userId, birth.date);
    setSaving(false);
    if (result.ok) {
      if (router.canGoBack()) router.back();
      else router.replace('/settings');
      return;
    }
    if (result.reason === 'under_18') setFieldError('dob_under_18');
    else setSaveError('dob_save_failed');
  }

  return (
    <Screen>
      <View style={{ gap: space[2.5] }}>
        <View style={{ alignSelf: 'flex-start' }}>
          <BackCircle testID="dob-back" label="Back" fallback="/settings" />
        </View>
        <Text style={text('screenTitle')} accessibilityRole="header" testID="dob-title">
          Date of birth
        </Text>
        <Text style={text('body')}>Your age helps your coach plan your training. Only you and your coach can see it.</Text>
      </View>
      {parts === null ? (
        <View accessibilityLabel="Loading" testID="dob-loading" style={{ flexDirection: 'row', gap: space[2.5] }}>
          <Skeleton width={72} height={56} radius={12} />
          <Skeleton width={72} height={56} radius={12} />
          <Skeleton width={104} height={56} radius={12} />
        </View>
      ) : (
        <>
          <BirthDateFields
            value={parts}
            onChange={(v) => {
              setParts(v);
              setFieldError(null);
            }}
            error={fieldError}
            errorText={fieldError === 'dob_under_18' ? UNDER_18_MESSAGE : undefined}
          />
          {saveError ? <ErrorText testID="dob-save-error" code={saveError} /> : null}
          <Button testID="dob-save" title={saving ? 'Saving...' : 'Save'} onPress={() => void save()} busy={saving} />
        </>
      )}
    </Screen>
  );
}
