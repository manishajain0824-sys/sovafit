import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  PROFILE_CARD_BIO_MAX,
  PROFILE_CARD_SWITCHES,
  SHELF_FULL_MESSAGE,
  STICKERS,
  bioProblem,
  cardStreakLabel,
  cleanBio,
  earnedShelf,
  liveStreak,
  localToday,
  shelfPickedLabel,
  startOfWeek,
  stickersDiscoveredLabel,
  toggleShelf,
  type ProfileCardSettings,
  type ProfileCardSwitch,
} from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { usePostMedia } from '@/components/community/use-post-media';
import { SwitchRow } from '@/components/metrics/parts';
import { Sticker } from '@/components/stickers/sticker';
import { Screen, TextField } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { fetchAlbum, readCachedAlbum } from '@/lib/album-api';
import type { AlbumData } from '@/lib/album-logic';
import { myProfile, type FeedPost } from '@/lib/community-api';
import { loadMyCardSettings, saveMyCardSettings } from '@/lib/profile-card-api';
import { useSession } from '@/lib/session';
import { useCommunity } from '@/lib/use-community';
import { fontFamilyFor } from '@/theme/fonts';
import { elevatedFill, palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const STICKER_NAME = new Map(STICKERS.map((s) => [s.key, s.name]));
const PICK_ART = 52;
const BIO_SAVE_MS = 700;
const NO_POSTS: FeedPost[] = [];

/**
 * Edit my profile card (owner-approved mockup, 8 Dec 2026): one switch per item, all off at the start, saved at once;
 * a one-line bio; a shelf of up to 6 stickers picked from the ones I earned. Preview opens my card as others see it.
 */
export default function EditProfileCardScreen() {
  const { text, space, radius, lift } = useTheme();
  const { session, workspace } = useSession();
  const { community } = useCommunity();
  const me = session?.user.id ?? '';
  const workspaceId = workspace?.workspaceId ?? null;
  const [settings, setSettings] = useState<ProfileCardSettings | null>(null);
  const [album, setAlbum] = useState<AlbumData | null>(null);
  const [profile, setProfile] = useState<{ name: string; avatarPath: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CardPerson | null>(null);
  const saved = useRef<ProfileCardSettings | null>(null);
  const bioTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    loadMyCardSettings()
      .then((s) => {
        if (!live) return;
        saved.current = s;
        setSettings(s);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Couldn’t load your card.'));
    void myProfile()
      .then((p) => live && p && setProfile(p))
      .catch(() => undefined);
    if (me && workspaceId) {
      void readCachedAlbum(me, workspaceId).then((a) => live && a && setAlbum((cur) => cur ?? a));
      fetchAlbum(me, workspaceId)
        .then((a) => live && setAlbum(a))
        .catch(() => undefined);
    }
    return () => {
      live = false;
      if (bioTimer.current) clearTimeout(bioTimer.current);
    };
  }, [me, workspaceId]);

  const avatarPaths = useMemo(() => [profile?.avatarPath ?? null], [profile]);
  const media = usePostMedia(NO_POSTS, avatarPaths);
  const avatarUrl = media.avatarOf(profile?.avatarPath ?? null);
  const name = profile?.name ?? 'You';

  // Earned here, newest first. A shelf sticker no longer held (another coach's) drops out.
  const earned = useMemo(
    () => [...(album?.awards ?? [])].sort((a, b) => b.firstEarnedAt.localeCompare(a.firstEarnedAt)),
    [album],
  );
  const earnedKeys = useMemo(() => new Set(earned.map((a) => a.key)), [earned]);
  const shelf = settings ? (album ? earnedShelf(settings.shelf, earnedKeys) : settings.shelf) : [];

  const save = (next: ProfileCardSettings) => {
    const before = saved.current;
    saveMyCardSettings(next)
      .then(() => {
        saved.current = next;
        setError(null);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Couldn’t save your card.');
        if (before) setSettings(before);
      });
  };

  const change = (patch: Partial<ProfileCardSettings>, now = true) => {
    if (!settings) return;
    const next = { ...settings, ...patch, shelf: patch.shelf ?? shelf };
    setSettings(next);
    if (bioTimer.current) clearTimeout(bioTimer.current);
    if (now) save(next);
    else bioTimer.current = setTimeout(() => (bioProblem(next.bio) ? undefined : save(next)), BIO_SAVE_MS);
  };

  const stats = album?.stats ?? null;
  const streakNow = stats ? liveStreak(stats.streak, stats.streakWeek, startOfWeek(localToday())) : 0;
  const notes: Record<ProfileCardSwitch, string> = {
    showMemberSince: 'The month you joined',
    showStreak: cardStreakLabel(streakNow),
    showWorkouts: String(stats?.workouts ?? 0),
    showStickers: stickersDiscoveredLabel(earned.length),
    showShelf: shelfPickedLabel(shelf.length),
    showBio: settings?.bio.trim() ? settings.bio.trim() : 'One line about you',
  };
  const bioError = settings ? bioProblem(settings.bio) : null;

  return (
    <Screen>
      <View style={[styles.row, { gap: space[2.5] }]}>
        <BackButton testID="profile-card-back" fallback="/community" />
        <View style={styles.flex} />
        {community && me ? (
          <Pressable
            testID="profile-card-preview"
            accessibilityRole="button"
            accessibilityLabel="Preview my card"
            onPress={() => setPreview({ id: me, name, avatarUrl })}
            style={({ pressed }) => [styles.pill, lift('button'), { borderRadius: radius.pill, paddingHorizontal: space[3.5] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={text('sectionHeading')}>Preview</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ gap: space[1] }}>
        <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          My profile card
        </Text>
        <Text style={text('caption')}>What your group sees when they tap your photo.</Text>
      </View>

      {error ? (
        <Text style={[text('body'), styles.error]} testID="profile-card-error">
          {error}
        </Text>
      ) : null}
      {!settings && !error ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}

      {settings ? (
        <>
          <View style={{ gap: space[2] }}>
            <View style={[styles.card, lift(), { borderRadius: radius.card, paddingHorizontal: space[3] }]}>
              <View style={[styles.row, styles.alwaysRow, { gap: space[3] }]} accessible accessibilityLabel={`Name and photo, ${name}, always shown`}>
                <CoachAvatar name={name} url={avatarUrl} size={36} ring={1.5} self />
                <View style={styles.flex}>
                  <Text style={text('sectionHeading')}>Name and photo</Text>
                  <Text style={text('caption')}>{name}</Text>
                </View>
                <Text style={[text('caption'), styles.always]}>Always shown</Text>
              </View>
              <View style={styles.divider} />
              {PROFILE_CARD_SWITCHES.map((s, i) => (
                <SwitchRow
                  key={s.key}
                  testID={`profile-card-${s.key}`}
                  label={s.label}
                  note={notes[s.key]}
                  on={settings[s.key]}
                  onToggle={() => change({ [s.key]: !settings[s.key] })}
                  last={i === PROFILE_CARD_SWITCHES.length - 1}
                />
              ))}
            </View>
            <Text style={[text('caption'), { paddingHorizontal: space[1] }]}>New members start with everything off.</Text>
          </View>

          <View style={{ gap: space[2] }}>
            <TextField
              label="Bio"
              testID="profile-card-bio"
              value={settings.bio}
              placeholder="One line about you"
              maxLength={PROFILE_CARD_BIO_MAX}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onChangeText={(t) => change({ bio: cleanBio(t) }, false)}
              onBlur={() => {
                if (bioTimer.current) clearTimeout(bioTimer.current);
                if (!bioError && saved.current?.bio !== settings.bio) save({ ...settings, shelf });
              }}
            />
            <View style={[styles.rowBetween, { paddingHorizontal: space[1] }]}>
              <Text style={[text('caption'), bioError ? styles.error : null]}>{bioError ?? 'One line, no links'}</Text>
              <Text style={text('caption')}>
                {settings.bio.length} / {PROFILE_CARD_BIO_MAX}
              </Text>
            </View>
          </View>

          <View style={{ gap: space[2] }} testID="profile-card-picker">
            <View style={styles.rowBetween}>
              <Text style={text('sectionHeading')}>Sticker shelf</Text>
              <Text style={text('caption')}>{shelfPickedLabel(shelf.length)}</Text>
            </View>
            <Text style={text('caption')}>
              {album === null
                ? 'Loading your stickers…'
                : earned.length === 0
                  ? 'Earn stickers by finishing workouts. They show up here to pick from.'
                  : `Your ${earned.length} ${earned.length === 1 ? 'sticker' : 'stickers'}, newest first. Tap to add or remove.`}
            </Text>
            <View style={styles.grid}>
              {earned.map((a) => {
                const at = shelf.indexOf(a.key);
                const on = at >= 0;
                const label = STICKER_NAME.get(a.key) ?? a.key;
                return (
                  <Pressable
                    key={a.key}
                    testID={`profile-card-pick-${a.key}`}
                    accessibilityRole="button"
                    accessibilityLabel={on ? `${label}, on your shelf, number ${at + 1}` : `${label}, add to your shelf`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      const r = toggleShelf(shelf, a.key);
                      if (r.full) {
                        Alert.alert(SHELF_FULL_MESSAGE);
                        return;
                      }
                      change({ shelf: r.shelf });
                    }}
                    style={({ pressed }) => [styles.pick, { borderRadius: radius.input }, on && styles.pickOn, pressed && { opacity: pressedOpacity }]}
                  >
                    <Sticker stickerKey={a.key} size={PICK_ART} shiny={a.shiny} variant="sm" />
                    <Text style={[text('caption'), styles.pickName, on && styles.pickNameOn]} numberOfLines={1}>
                      {label}
                    </Text>
                    {on ? (
                      <View style={styles.order}>
                        <Text style={styles.orderText}>{at + 1}</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.note, { borderRadius: radius.input, padding: space[3], gap: space[2] }]}>
            <Text style={styles.noteMark}>i</Text>
            <Text style={[text('caption'), styles.flex]}>
              <Text style={styles.bold}>Never on your card:</Text> weight, body fat, Apple Health readings, pain flags or your coach’s notes.
            </Text>
          </View>
        </>
      ) : null}

      {community ? <ProfileCardSheet person={preview} communityId={community.id} me={me} onClose={() => setPreview(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  flex: { flex: 1 },
  pill: { minHeight: 44, justifyContent: 'center', backgroundColor: elevatedFill },
  card: { backgroundColor: palette.card },
  alwaysRow: { minHeight: 56 },
  always: { fontFamily: fontFamilyFor('sans', 700) },
  divider: { height: 1, backgroundColor: palette.divider },
  error: { color: palette.error },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  pick: { width: '25%', alignItems: 'center', paddingVertical: 4, borderWidth: 1.5, borderColor: 'transparent' },
  pickOn: { borderColor: palette.brand, backgroundColor: palette.fill },
  pickName: { maxWidth: '96%' },
  pickNameOn: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  order: { position: 'absolute', top: 4, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.brand },
  orderText: { color: palette.onBrand, fontFamily: fontFamilyFor('sans', 800), fontSize: 13 },
  note: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.divider },
  noteMark: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 800), fontSize: 16, lineHeight: 18 },
  bold: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});
