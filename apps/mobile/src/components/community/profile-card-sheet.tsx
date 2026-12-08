import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  STICKERS,
  STREAK_CAPTION,
  isBareCard,
  memberSinceLabel,
  stickersCaption,
  workoutsCaption,
  type ProfileCardView,
} from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { Sticker } from '@/components/stickers/sticker';
import { Button, useReduceMotion } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { fetchProfileCard } from '@/lib/profile-card-api';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, sheetFill, stickerTheme, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { CoachBadge } from './post-item';

/** Who was tapped: what the feed already knows, shown at once while the card loads. */
export type CardPerson = { id: string; name: string; avatarUrl: string | null };

const STICKER_NAME = new Map(STICKERS.map((s) => [s.key, s.name]));
const SHELF_ART = 64;
const CLOSE_DRAG = 90;

/**
 * A member's profile card as a bottom sheet over Community (owner-approved mockup, 8 Dec 2026). Name and photo always;
 * the rest only what the member switched on. Close with the ×, a tap on the dimmed feed or a swipe down.
 */
export function ProfileCardSheet({ person, communityId, me, onClose }: { person: CardPerson | null; communityId: string; me: string; onClose: () => void }) {
  const { text, space, radius } = useTheme();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [card, setCard] = useState<ProfileCardView | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const mine = person?.id === me;

  useEffect(() => {
    if (!person) return;
    let live = true;
    setCard(undefined);
    setFailed(false);
    fetchProfileCard(person.id, communityId)
      .then((c) => live && setCard(c))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [person, communityId]);

  // Swipe down to close: the sheet follows the finger and closes past CLOSE_DRAG, else springs back.
  const drag = useRef(new Animated.Value(0)).current;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > CLOSE_DRAG || g.vy > 1.2) onClose();
          else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [drag, onClose],
  );
  useEffect(() => {
    if (person) drag.setValue(0);
  }, [person, drag]);

  const name = card?.name ?? person?.name ?? '';
  const firstName = name.split(' ')[0] ?? name;
  const stats: { value: number; caption: string; testID: string }[] = [];
  if (card?.streak !== undefined) stats.push({ value: card.streak, caption: STREAK_CAPTION, testID: 'card-streak' });
  if (card?.workouts !== undefined) stats.push({ value: card.workouts, caption: workoutsCaption(card.workouts), testID: 'card-workouts' });
  if (card?.stickersDiscovered !== undefined) stats.push({ value: card.stickersDiscovered, caption: stickersCaption(card.stickersDiscovered), testID: 'card-stickers' });
  const bare = card ? isBareCard(card) : true;

  return (
    <Modal visible={person !== null} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close card" testID="profile-card-scrim" />
      {person ? (
        <Animated.View
          {...pan.panHandlers}
          style={[styles.sheet, { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, maxHeight: screen.height * 0.88, paddingBottom: Math.max(insets.bottom, space[4]), transform: [{ translateY: drag }] }]}
          testID="profile-card-sheet"
          accessibilityViewIsModal
        >
          <View style={styles.grab} />
          <View style={[styles.closeRow, { paddingHorizontal: space[3] }]}>
            <CloseButton testID="profile-card-close" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: space[4], gap: space[4] }} bounces={false}>
            <View style={[styles.center, { gap: space[1] }]}>
              <CoachAvatar name={name} url={person.avatarUrl} size={92} ring={2} self={mine} />
              <View style={[styles.nameRow, { gap: space[2], marginTop: space[2] }]}>
                <Text style={[text('screenTitle'), styles.centerText]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="profile-card-name">
                  {name}
                </Text>
                {card?.isCoach ? <CoachBadge /> : null}
              </View>
              {card?.memberSince ? (
                <Text style={text('caption')} testID="card-member-since">
                  {memberSinceLabel(card.memberSince)}
                </Text>
              ) : mine ? (
                <Text style={text('caption')}>This is you</Text>
              ) : null}
              {card?.bio ? (
                <Text style={[text('body'), styles.centerText, { marginTop: space[2] }]} testID="card-bio">
                  {card.bio}
                </Text>
              ) : null}
            </View>

            {card === undefined && !failed ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading card" /> : null}
            {failed ? <Text style={[text('caption'), styles.centerText]}>Couldn’t load the rest of this card.</Text> : null}

            {stats.length > 0 ? (
              <View style={[styles.stats, { gap: space[2] }]}>
                {stats.map((s) => (
                  <View
                    key={s.testID}
                    testID={s.testID}
                    accessible
                    accessibilityLabel={`${s.value} ${s.caption}`}
                    style={[styles.stat, { borderRadius: radius.input, padding: space[2.5] }]}
                  >
                    <Text style={styles.statValue} maxFontSizeMultiplier={1.4}>
                      {s.value}
                    </Text>
                    <Text style={text('caption')} maxFontSizeMultiplier={1.4}>
                      {s.caption}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {card?.shelf ? (
              <View testID="card-shelf">
                <View style={styles.shelfHead}>
                  <Text style={text('sectionHeading')}>Sticker shelf</Text>
                  {mine ? null : <Text style={text('caption')}>Picked by {firstName}</Text>}
                </View>
                {[card.shelf.slice(0, 3), card.shelf.slice(3, 6)]
                  .filter((row) => row.length > 0)
                  .map((row, i) => (
                    <View key={i}>
                      <View style={styles.shelfRow}>
                        {row.map((s) => (
                          <View key={s.key} style={styles.shelfItem} accessible accessibilityLabel={STICKER_NAME.get(s.key) ?? s.key}>
                            <Sticker stickerKey={s.key} size={SHELF_ART} shiny={s.shiny} variant="sm" />
                            <Text style={[text('caption'), styles.centerText]} numberOfLines={1}>
                              {STICKER_NAME.get(s.key) ?? ''}
                            </Text>
                          </View>
                        ))}
                        {Array.from({ length: 3 - row.length }, (_, k) => (
                          <View key={`gap-${k}`} style={styles.shelfItem} />
                        ))}
                      </View>
                      <View style={[styles.ledge, { marginBottom: space[2] }]} />
                    </View>
                  ))}
              </View>
            ) : null}

            {mine ? (
              <View style={{ gap: space[3] }}>
                {card !== undefined && bare ? (
                  <View style={[styles.note, { borderRadius: radius.input, padding: space[3], gap: space[2] }]} testID="profile-card-hint">
                    <Text style={styles.noteMark}>i</Text>
                    <Text style={[text('caption'), styles.flex]}>
                      Your group sees <Text style={styles.bold}>only your name and photo</Text>. You can add your streak, stickers and a short bio.
                    </Text>
                  </View>
                ) : null}
                <Button
                  title="Edit my profile card"
                  testID="profile-card-edit"
                  onPress={() => {
                    onClose();
                    router.push('/community/profile-card');
                  }}
                />
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: palette.onBrand, opacity: stickerTheme.scrimOpacity },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: sheetFill },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginTop: 8, backgroundColor: palette.divider },
  closeRow: { alignItems: 'flex-end', marginTop: -6, marginBottom: -36, zIndex: 1, elevation: 1 },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider },
  statValue: { color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontSize: 22, lineHeight: 26, fontVariant: ['tabular-nums'] },
  shelfHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 },
  shelfRow: { flexDirection: 'row' },
  shelfItem: { flex: 1, alignItems: 'center' },
  ledge: { height: 6, borderRadius: 3, marginHorizontal: 6, backgroundColor: palette.divider },
  note: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.divider },
  noteMark: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 800), fontSize: 16, lineHeight: 18 },
  bold: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  flex: { flex: 1 },
});
