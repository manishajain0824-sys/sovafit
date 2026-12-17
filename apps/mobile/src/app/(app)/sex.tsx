import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PROFILE_SEXES, PROFILE_SEX_LABELS, type ErrorCode, type ProfileSex } from '@caltracker/shared';
import { BackCircle } from '@/components/settings/settings-list';
import { ErrorText, Screen } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { ACCOUNT_ROW_MIN, ACCOUNT_SKELETON, accountListCard, accountTickColor } from '@/components/ui/painter-account';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchMySex, saveMySex } from '@/lib/profile-sex-api';
import { useSession } from '@/lib/session';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Profile › Sex (optional, 8 Dec 2026): Female / Male / Prefer not to say, the chosen one with a copper ✓. One tap saves
 * it and goes back. Only used to show the matching "Typical for your age" line on Metrics; only the client and their
 * coach can see it.
 */
export default function SexScreen() {
  const { text, space, scheme } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [value, setValue] = useState<ProfileSex | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchMySex(userId)
      .then((s) => alive && setValue(s))
      .catch(() => alive && setValue(null));
    return () => {
      alive = false;
    };
  }, [userId]);

  async function choose(sex: ProfileSex) {
    if (!userId || saving) return;
    setError(null);
    setSaving(true);
    const before = value;
    setValue(sex);
    const ok = await saveMySex(userId, sex);
    setSaving(false);
    if (!ok) {
      setValue(before);
      setError('sex_save_failed');
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/settings');
  }

  return (
    <Screen>
      <View style={{ gap: space[2.5] }}>
        <View style={styles.start}>
          <BackCircle testID="sex-back" label="Back" fallback="/settings" />
        </View>
        <Text style={text('screenTitle')} accessibilityRole="header" testID="sex-title">
          Sex
        </Text>
        <Text style={text('body')}>Optional. It picks the typical range for your age on Metrics. Only you and your coach can see it.</Text>
      </View>
      {value === undefined ? (
        <View style={[accountListCard(scheme), { padding: space[3], gap: space[4] }]} accessibilityLabel="Loading" testID={'sex-loading'}>
          {Array.from({ length: ACCOUNT_SKELETON.rows }, (_, i) => (
            <Skeleton key={i} width={i === 1 ? '50%' : '65%'} height={ACCOUNT_SKELETON.height} />
          ))}
        </View>
      ) : (
        // ph-no-capture: a tap here is never autocaptured (the choice is private), and the testIDs carry no value.
        <View style={accountListCard(scheme)} accessibilityRole="radiogroup" accessibilityLabel="Sex" ph-no-capture>
          {PROFILE_SEXES.map((s, i) => {
            const on = s === value;
            return (
              <Pressable
                key={s}
                testID={`sex-option-${i}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled: saving }}
                accessibilityLabel={PROFILE_SEX_LABELS[s]}
                onPress={() => void choose(s)}
                style={({ pressed }) => [styles.row, { gap: space[3], paddingHorizontal: space[3] }, pressed && styles.pressed]}
              >
                {i > 0 ? <Divider edge="top" inset={space[3]} /> : null}
                <Text style={[text('sectionHeading'), styles.label]}>{PROFILE_SEX_LABELS[s]}</Text>
                {on ? (
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={accountTickColor(scheme)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" testID={`sex-option-${i}-on`}>
                    <Path d="M5 12.5l4.5 4.5L19 7.5" />
                  </Svg>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
      {error ? <ErrorText testID="sex-save-error" code={error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ACCOUNT_ROW_MIN },
  label: { flex: 1, fontSize: 16 },
  pressed: { opacity: pressedOpacity },
});
