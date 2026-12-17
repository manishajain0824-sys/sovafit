import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FOOD_REGIONS, toggleFoodRegion } from '@caltracker/shared';
import { BackCircle } from '@/components/settings/settings-list';
import { ErrorText, Screen } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { ACCOUNT_ROW_MIN, ACCOUNT_SKELETON, accountListCard, accountTickColor } from '@/components/ui/painter-account';
import { Skeleton } from '@/components/ui/skeleton';
import { markFoodRegionAsked, useFoodRegions } from '@/lib/use-food-regions';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Profile › Food region (optional): up to three countries whose foods Add food lists first. Each tap saves at once; none
 * ticked = off (today's order). Country codes only, no location; your coach cannot see it.
 */
export default function FoodRegionScreen() {
  const { text, space, scheme } = useTheme();
  const router = useRouter();
  const userId = useSession().session?.user.id ?? null;
  const { regions, save } = useFoodRegions(userId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggle(code: string) {
    if (saving || regions === undefined) return;
    setSaving(true);
    setFailed(false);
    const ok = await save(toggleFoodRegion(regions, code));
    if (ok && userId) await markFoodRegionAsked(userId);
    setFailed(!ok);
    setSaving(false);
  }

  return (
    <Screen>
      <View style={{ gap: space[2.5] }}>
        <View style={styles.start}>
          <BackCircle testID="food-region-back" label="Back" fallback="/settings" />
        </View>
        <Text style={text('screenTitle')} accessibilityRole="header" testID="food-region-title">
          Food region
        </Text>
        <Text style={text('body')}>Optional. Add food lists foods from these countries first. We save only the country, never your location, and your coach can't see it.</Text>
      </View>
      {regions === undefined ? (
        <View style={[accountListCard(scheme), { padding: space[3], gap: space[4] }]} accessibilityLabel="Loading" testID={'food-loading'}>
          {Array.from({ length: ACCOUNT_SKELETON.rows }, (_, i) => (
            <Skeleton key={i} width={i === 1 ? '50%' : '65%'} height={ACCOUNT_SKELETON.height} />
          ))}
        </View>
      ) : (
        <View style={accountListCard(scheme)} accessibilityLabel="Food region" ph-no-capture>
          {FOOD_REGIONS.map((r, i) => {
            const on = (regions ?? []).includes(r.code);
            return (
              <Pressable
                key={r.code}
                testID={`food-region-option-${r.code}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: saving }}
                accessibilityLabel={r.name}
                onPress={() => void toggle(r.code)}
                style={({ pressed }) => [styles.row, { gap: space[3], paddingHorizontal: space[3] }, pressed && styles.pressed]}
              >
                {i > 0 ? <Divider edge="top" inset={space[3]} /> : null}
                <Text style={[text('sectionHeading'), styles.label]}>{r.name}</Text>
                {on ? (
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={accountTickColor(scheme)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" testID={`food-region-option-${r.code}-on`}>
                    <Path d="M5 12.5l4.5 4.5L19 7.5" />
                  </Svg>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
      {failed ? <ErrorText testID="food-region-save-error" code="form_save_failed" /> : null}
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} accessibilityRole="button" accessibilityLabel="Done" testID="food-region-done" style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
        <Text style={text('sectionHeading')}>Done</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ACCOUNT_ROW_MIN },
  label: { flex: 1, fontSize: 16 },
  done: { minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: pressedOpacity },
});
