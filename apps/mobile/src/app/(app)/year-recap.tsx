// "Your <year>": the client's year as a one-minute climb (approved drawing v4, feedback/2027-01-01-year-recap/v4).
// All numbers and words come from packages/shared (yearRecap, recapWords, recapTrailCard); this file only draws them.
// Taps: left 30% back, right 70% next; holding pauses; the buttons never move the story. A screen reader turns off the
// auto-advance; Reduce Motion keeps everything still. Our own tune plays unless muted (silent switch = silent).
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Image, PixelRatio, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import Svg, { Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { barStages, goalLine, recapStages, recapSummary, recapTrailCard, recapWords, stepGoal, type RecapStage, type RecapTrailCard, type RecapWords, type YearRecap } from '@caltracker/shared';
import { OffScreen } from '@/components/stickers/share-card';
import { mascotImage } from '@/components/year-recap/mascots';
import { ShareToCommunity } from '@/components/year-recap/share-community';
import { fitCardWidth, TRAIL_CARD_PICTURE } from '@/lib/recap-layout';
import { BarbellArt, CairnArt, DaysArt, FlagArt, PackArt, PeaksArt, RidgeArt, StickerFan } from '@/components/year-recap/stage-art';
import { useReduceMotion, useScreenReaderSetting } from '@/components/ui';
import { CloseIcon } from '@/components/ui/icons';
import { captureOptions, SAVED_STORY_PX } from '@/lib/save-image-logic';
import { SAVE_MESSAGES, saveCardToPhotos } from '@/lib/save-image';
import { stickerImage } from '@/lib/sticker-assets';
import { storyBack, storyBar, storyDuration, storyNext, storyPause, storyClock, storyStart, type StoryState } from '@/lib/story-player';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { useRecapGoal, useYearRecap } from '@/lib/use-year-recap';
import { readMuted, saveMuted } from '@/lib/year-recap-api';
import { startRecapMusic, type RecapMusic } from '@/lib/year-recap-sound';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { RECAP_CARD, RECAP_FIXED, RECAP_INK, RECAP_SKIES, type RecapInk, type RecapSky } from '@/theme/year-recap-colours';
import owlHead from '../../../assets/images/sova/sova.png';
import summitOwl from '../../../assets/images/sova/coach-new-year.png';

const SERIF = fontFamilyFor('serif', 700);
const SANS7 = fontFamilyFor('sans', 700);
const SANS8 = fontFamilyFor('sans', 800);
// The story is a fixed-size picture (like the New Year greeting): its words grow with the phone's text size only up to
// the heading cap, so nothing splits mid-word or runs under Save (phone check, AX XXXL).
/** True inside a picture (the trail card, the saved frames): its words keep their drawn size whatever the phone's text size. */
const FixedText = createContext(false);

function RText(props: React.ComponentProps<typeof Text>) {
  const fixed = useContext(FixedText);
  return fixed ? <Text {...props} allowFontScaling={false} maxFontSizeMultiplier={1} /> : <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} {...props} />;
}

const SKY_ORDER: RecapSky[] = ['dawn', 'day', 'dusk'];
const ignore = () => {};
const NO_SAVE: readonly RecapStage[] = ['goal', 'summit', 'animal'];

export default function YearRecapScreen() {
  const state = useYearRecap();
  const { scheme } = useTheme();
  const ink = RECAP_INK[scheme === 'dark' ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();
  if (state.status !== 'ready') {
    return (
      <Sky sky="day" scheme={scheme}>
        <View style={[styles.center, { paddingTop: insets.top }]}>
          {state.status === 'loading' ? (
            <ActivityIndicator color={ink.text} accessibilityLabel="Loading your year" />
          ) : (
            <>
              <RText style={[styles.p, { color: ink.text2 }]}>{state.status === 'error' ? 'Your year can’t load right now. Check your connection.' : 'There’s no year to show here.'}</RText>
              {state.status === 'error' ? <Pill ink={ink} label="Try again" onPress={state.retry} /> : null}
              <Pill ink={ink} label="Close" onPress={() => router.back()} />
            </>
          )}
        </View>
      </Sky>
    );
  }
  return <Story recap={state.recap} />;
}

function Story({ recap }: { recap: YearRecap }) {
  const { scheme } = useTheme();
  const dark = scheme === 'dark';
  const ink = RECAP_INK[dark ? 'dark' : 'light'];
  const units = useUnits() ?? 'kg';
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReaderSetting() ?? false;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const userId = useSession().session?.user.id ?? null;
  const words = useMemo(() => recapWords(recap, units), [recap, units]);
  const card = useMemo(() => recapTrailCard(recap, units), [recap, units]);
  const summary = recapSummary(recap);
  const stages = useMemo(() => recapStages(recap), [recap]);
  const bars = barStages(stages);
  const [started, setStarted] = useState(false);
  const [story, setStory] = useState<StoryState>(() => storyStart(stages.length));
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const music = useRef<RecapMusic | null>(null);
  const savedRef = useRef<HostInstance>(null);
  const stage = stages[story.index] ?? 'base';
  const duration = storyDuration(stage, screenReader);

  useEffect(() => {
    if (userId) void readMuted(userId).then(setMuted).catch(ignore);
  }, [userId]);

  // The tune starts with the story and stops with it.
  useEffect(() => {
    if (!started) return;
    const m = startRecapMusic({ muted });
    music.current = m;
    return () => {
      m.stop();
      music.current = null;
    };
    // Muting later goes through setMuted, not a restart.
     
  }, [started]);
  useEffect(() => music.current?.setMuted(muted), [muted]);
  useEffect(() => music.current?.setPaused(story.paused), [story.paused]);

  // The clock: stops while paused, on the goal and the card, and with a screen reader.
  useEffect(() => {
    if (!started || story.paused || duration === null) return;
    const t = setInterval(storyClock(setStory, duration), 100);
    return () => clearInterval(t);
  }, [started, story.paused, duration]);

  // Summit: the owl cheers. Trail animal: a grey silhouette for a moment, then the reveal.
  useEffect(() => {
    if (!started) return;
    if (stage === 'summit') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ignore);
    if (stage !== 'animal') return;
    setRevealed(false);
    const t = setTimeout(() => {
      setRevealed(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ignore);
    }, 1500);
    return () => clearTimeout(t);
  }, [stage, started]);

  // Each stage fades in, unless Reduce Motion.
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 280, useNativeDriver: true }).start();
  }, [stage, reduceMotion, fade]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (userId) void saveMuted(userId, next).catch(ignore);
  };
  const save = useCallback(() => {
    void saveCardToPhotos(savedRef, 'story')
      .catch(() => 'failed' as const)
      .then((result) => setToast(SAVE_MESSAGES[result]));
  }, []);
  // iPhone only: the share sheet with the still picture. Closing it, or a failed capture, says nothing.
  const share = useCallback(() => {
    void captureRef(savedRef, { ...captureOptions('story', false, Platform.OS, PixelRatio.get()), result: 'tmpfile' })
      .then((uri) => Share.share({ url: uri }))
      .catch(ignore);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const skyFor = (s: RecapStage): RecapSky => (s === 'card' ? 'day' : (SKY_ORDER[stages.indexOf(s) % 3] ?? 'day'));
  const close = () => router.back();

  if (!started) {
    const intro = summary.intro;
    return (
      <Sky sky="dawn" scheme={scheme}>
        <View style={[styles.fill, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
          <TopRow ink={ink} title={words.title} onClose={close} />
          <View style={styles.introBody}>
            <View style={[styles.stagePill, { backgroundColor: ink.chip }]}>
              <RText style={[styles.stageNum, { backgroundColor: ink.text, color: RECAP_SKIES[dark ? 'dark' : 'light'].dawn[0] }]}>{intro.chip}</RText>
              <RText style={[styles.stageText, { color: ink.text }]}>{intro.chipText}</RText>
            </View>
            <Heading ink={ink} heading={intro.heading} accent={intro.accent} />
            <RText style={[styles.p, { color: ink.text2 }]}>{intro.line}</RText>
            <Image source={owlHead} style={{ width: 150, height: 150, marginTop: 20 }} resizeMode="contain" accessible={false} />
          </View>
          <View style={styles.padX}>
            <BigButton ink={ink} label={intro.start} onPress={() => setStarted(true)} />
          </View>
        </View>
      </Sky>
    );
  }

  const barIndex = bars.indexOf(stage) >= 0 ? bars.indexOf(stage) : bars.length - 1;
  const canSave = !NO_SAVE.includes(stage);
  const onTap = (x: number) => {
    if (story.paused) return setStory((s) => storyPause(s, false));
    setStory((s) => (x < width * 0.3 ? storyBack(s) : storyNext(s)));
  };

  return (
    <Sky sky={skyFor(stage)} scheme={scheme}>
      <View style={[styles.fill, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 6 }]}>
        <View style={styles.bars} accessible={false}>
          {bars.map((b, i) => (
            <View key={b} style={[styles.bar, { backgroundColor: ink.dim }]}>
              <View style={{ height: 3, borderRadius: 2, backgroundColor: ink.text, width: `${storyBar({ ...story, index: barIndex }, i, stage === b ? duration : null) * 100}%` }} />
            </View>
          ))}
        </View>
        <TopRow
          ink={ink}
          title={words.title}
          onClose={close}
          paused={story.paused}
          onPause={() => setStory((s) => storyPause(s, !s.paused))}
          muted={muted}
          onMute={toggleMute}
        />
        <View style={[styles.stagePill, { backgroundColor: ink.chip }]} accessibilityRole="header">
          <RText style={[styles.stageNum, { backgroundColor: ink.text, color: RECAP_SKIES[dark ? 'dark' : 'light'][skyFor(stage)][0] }]}>{words.marker(stage).toUpperCase()}</RText>
          <RText style={[styles.stageText, { color: ink.text }]}>{words.stage[stage].toUpperCase()}</RText>
        </View>
        <RText style={[styles.gnum, { color: ink.num }]} accessible={false}>
          {String(story.index + 1).padStart(2, '0')}
        </RText>
        {stage === 'card' ? (
          // The last card sits outside the tap-through Pressable so it scrolls by swipe on iOS and Android; it is also
          // narrowed to fit above the buttons. A tap on the left still goes back.
          <Animated.View style={[styles.body, { opacity: fade }]}>
            <CardStage card={card} onTap={onTap} />
          </Animated.View>
        ) : (
          <Pressable
            style={styles.body}
            onPress={(e) => onTap(e.nativeEvent.pageX)}
            onLongPress={() => setStory((s) => storyPause(s, true))}
            delayLongPress={250}
            accessible={false}
          >
            <Animated.View style={[styles.fill, { opacity: fade }]}>
              {/* Every stage scrolls when large text makes it taller than the screen. */}
    <ScrollView contentContainerStyle={styles.stageScroll} showsVerticalScrollIndicator={false}>
                <StageBody stage={stage} words={words} recap={recap} ink={ink} scheme={scheme} revealed={revealed || reduceMotion} onNext={() => setStory(storyNext)} />
              </ScrollView>
            </Animated.View>
          </Pressable>
        )}
        {stage === 'goal' ? null : <Walk ink={ink} progress={bars.length > 1 ? barIndex / (bars.length - 1) : 1} />}
        <View style={styles.act}>
          {stage === 'card' ? (
            <CardActions ink={ink} onSave={save} onShare={share} onAgain={() => setStory(storyStart(stages.length))} />
          ) : (
            <>
              {screenReader && story.index > 0 ? <Pill ink={ink} label="Back" onPress={() => setStory(storyBack)} /> : null}
              {canSave ? <Pill ink={ink} label="Save" onPress={save} /> : null}
              {screenReader && stage !== 'goal' ? <Pill ink={ink} label="Next" onPress={() => setStory(storyNext)} /> : null}
            </>
          )}
        </View>
        {stage === 'card' ? (
          // share-v2: the buttons, then Share to community, then the note under them.
          <View style={styles.cardFoot}>
            <ShareToCommunity year={recap.year} ink={ink} preview={(w) => <TrailCard card={card} width={w} />} />
            <RText style={[styles.fine, { color: ink.text2 }]}>
              {Platform.OS === 'ios' ? 'Save · Share · Watch again. No name, photos, body numbers or dates on it.' : 'Save · Watch again. On Android, share from Photos. No name, photos, body numbers or dates on it.'}
            </RText>
          </View>
        ) : null}
        {story.paused ? (
          <Pressable style={styles.paused} onPress={() => setStory((s) => storyPause(s, false))} accessibilityRole="button" accessibilityLabel="Paused. Tap to go on">
            <View style={styles.pausedPill}>
              <RText style={styles.pausedText}>Paused · tap to go on</RText>
            </View>
          </Pressable>
        ) : null}
        {toast ? (
          <View style={[styles.toast, { bottom: insets.bottom + 70 }]} accessibilityLiveRegion="polite">
            <RText style={styles.toastText}>{toast}</RText>
          </View>
        ) : null}
      </View>
      <OffScreen>
        <SavedFrame ref={savedRef} stage={stage} words={words} card={card} recap={recap} ink={ink} scheme={scheme} sky={skyFor(stage)} />
      </OffScreen>
    </Sky>
  );
}

type BodyProps = { stage: RecapStage; words: RecapWords; recap: YearRecap; ink: RecapInk; scheme: 'light' | 'dark'; revealed: boolean; onNext: () => void };

function StageBody({ stage, words, recap, ink, scheme, revealed, onNext }: BodyProps) {
  const { width } = useWindowDimensions();
  const artW = Math.min(300, width - 60);
  switch (stage) {
    case 'base':
      return (
        <>
          <RText style={[styles.p, { color: ink.text2 }]}>{words.base.kicker}</RText>
          <Heading ink={ink} heading={words.base.heading} accent={words.base.accent} big />
          <Obj>
            <FlagArt width={artW} height={artW * 0.7} ink={ink} />
          </Obj>
          <RText style={[styles.p, { color: ink.text2 }]}>{words.base.line}</RText>
        </>
      );
    case 'trail':
      return (
        <>
          <Heading ink={ink} heading={words.trail.heading} accent={words.trail.accent} />
          <Big ink={ink} big={words.trail.big} unit={words.trail.unit} />
          {words.trail.line ? (
            <RText style={[styles.p, { color: ink.text2 }]}>
              {words.trail.line} <RText style={{ color: ink.text, fontFamily: SANS8 }}>{words.trail.bold}</RText>
            </RText>
          ) : null}
          <Obj>
            <RidgeArt width={width - 52} height={150} ink={ink} months={words.trail.months} top={words.trail.top} />
          </Obj>
        </>
      );
    case 'streak':
      return words.streak ? (
        <>
          <Heading ink={ink} heading={words.streak.heading} accent={null} />
          <Big ink={ink} big={words.streak.big} unit={words.streak.unit} />
          <RText style={[styles.p, { color: ink.text2 }]}>{words.streak.line}</RText>
          <Obj>
            <CairnArt width={artW} height={170} ink={ink} stones={words.streak.stones} />
          </Obj>
          <Chip ink={ink} label={words.streak.chip} />
        </>
      ) : null;
    case 'hours':
      return (
        <>
          <RText style={[styles.line, { color: ink.text }]} accessibilityRole="header">
            {words.hours.heading} <RText style={{ color: ink.accent }}>{words.hours.accent}</RText>
            {words.hours.after}
          </RText>
          <Big ink={ink} big={words.hours.big} unit={words.hours.unit} />
          <RText style={[styles.p, { color: ink.text2 }]}>{words.hours.line}</RText>
          <Obj>
            <DaysArt width={artW} ink={ink} days={words.hours.days} />
          </Obj>
        </>
      );
    case 'carried': {
      const hippo = words.carried.sticker ? stickerImage(words.carried.sticker, 'lg') : null;
      return (
        <>
          <Heading ink={ink} heading={words.carried.heading} accent={null} left />
          <Big ink={ink} big={words.carried.big} unit={words.carried.unit} left />
          {hippo ? <RText style={[styles.line, styles.left, { color: ink.accent }]}>{words.carried.accent}</RText> : <RText style={[styles.line, { color: ink.accent }]}>{words.carried.accent}</RText>}
          <RText style={[styles.p, hippo ? styles.left : null, { color: ink.text2 }]}>{words.carried.line}</RText>
          <Obj>{hippo ? <Image source={hippo} style={styles.hippo} resizeMode="contain" accessible={false} /> : <PackArt width={170} height={170} ink={ink} />}</Obj>
        </>
      );
    }
    case 'bests':
      return (
        <>
          <Heading ink={ink} heading={words.bests.heading} accent={words.bests.accent} />
          <Big ink={ink} big={words.bests.big} unit={words.bests.unit} />
          <Obj>
            <PeaksArt width={artW * 0.75} height={artW * 0.45} ink={ink} />
          </Obj>
          <View style={styles.jumps}>
            {words.bests.rows.map((r) => (
              <View key={r.name} style={[styles.jump, { backgroundColor: ink.chip }]}>
                <View style={{ flex: 1 }}>
                  <RText style={[styles.jumpName, { color: ink.text }]}>{r.name}</RText>
                  <RText style={[styles.small, { color: ink.text2 }]}>{r.fromTo}</RText>
                </View>
                <RText style={[styles.jumpGain, { color: ink.accent }]}>{r.gain}</RText>
              </View>
            ))}
          </View>
        </>
      );
    case 'goto':
      return words.goto ? (
        <>
          <RText style={[styles.p, { color: ink.text2 }]}>{words.goto.kicker}</RText>
          <RText style={[styles.line, { color: ink.accent }]} accessibilityRole="header">
            {words.goto.name}
          </RText>
          <Obj>
            <BarbellArt width={artW} ink={ink} />
          </Obj>
          {words.goto.line ? <RText style={[styles.p, { color: ink.text2 }]}>{words.goto.line}</RText> : null}
        </>
      ) : null;
    case 'strong':
      return words.strong ? (
        <>
          <Heading ink={ink} heading={words.strong.heading} accent={words.strong.accent} left />
          <View style={styles.bars3}>
            {words.strong.rows.map((r, i) => (
              <View key={r.group} accessible accessibilityLabel={`${r.group}, ${r.pct}%`}>
                <View style={styles.rowBetween}>
                  <RText style={[styles.jumpName, { color: ink.text }]}>{r.group}</RText>
                  <RText style={[styles.jumpName, { color: ink.accent }]}>{r.pct}%</RText>
                </View>
                <View style={{ height: 30, borderRadius: 10, marginTop: 6, width: `${Math.max(8, (r.pct / (words.strong?.rows[0]?.pct ?? 100)) * 100)}%`, backgroundColor: i === 0 ? ink.copper : ink.object }} />
              </View>
            ))}
          </View>
          <RText style={[styles.p, { color: ink.text2 }]}>{words.strong.line}</RText>
        </>
      ) : null;
    case 'finds':
      return (
        <>
          <Heading ink={ink} heading={words.finds.heading} accent={words.finds.accent} />
          <Big ink={ink} big={words.finds.big} unit={words.finds.unit} />
          <Obj>
            <StickerFan keys={words.finds.keys} size={Math.min(140, artW * 0.5)} />
          </Obj>
          <RText style={[styles.p, { color: ink.text2 }]}>{words.finds.line}</RText>
        </>
      );
    case 'goal':
      return <GoalStage words={words} recap={recap} ink={ink} onNext={onNext} />;
    case 'summit':
      return (
        <>
          <Heading ink={ink} heading={words.summit.heading} accent={words.summit.accent} />
          <RText style={[styles.p, { color: ink.text2 }]}>{words.summit.line}</RText>
          <Obj>
            <Image source={summitOwl} style={{ width: artW * 0.8, height: artW * 0.8 }} resizeMode="contain" accessible={false} />
          </Obj>
          <BigButton ink={ink} label={`${words.summit.next} →`} onPress={onNext} />
        </>
      );
    case 'animal': {
      const a = words.animal;
      const src = a ? mascotImage(a.mascot, scheme) : null;
      if (!a) return null;
      return (
        <>
          <RText style={[styles.p, { color: ink.text2 }]}>{a.kicker}</RText>
          <Obj>{src ? <Image key={revealed ? 'shown' : 'locked'} source={src} style={{ width: artW, height: artW, tintColor: revealed ? undefined : ink.dim }} resizeMode="contain" accessible={false} /> : null}</Obj>
          {revealed ? (
            <>
              <Heading ink={ink} heading={a.heading} accent={a.accent} />
              <RText style={[styles.p, { color: ink.text2 }]}>{a.line}</RText>
              <RText style={[styles.fine, { color: ink.text2 }]}>{a.fine}</RText>
            </>
          ) : (
            <>
              <RText style={[styles.line, { color: ink.text }]}>{a.locked}</RText>
              <RText style={[styles.p, { color: ink.text2 }]}>{a.lockedLine}</RText>
            </>
          )}
        </>
      );
    }
    case 'card':
      // Drawn by CardStage, outside the tap-through area.
      return null;
  }
}

function GoalStage({ words, recap, ink, onNext }: { words: RecapWords; recap: YearRecap; ink: RecapInk; onNext: () => void }) {
  const [goal, setGoal] = useState(words.goal.suggested);
  const { save } = useRecapGoal(words.goal.nextYear);
  const step = (dir: 1 | -1) => {
    setGoal((g) => stepGoal(g, dir));
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore);
  };
  return (
    <>
      <Heading ink={ink} heading={words.goal.heading} accent={words.goal.accent} />
      <View style={styles.goalRow}>
        <RoundButton ink={ink} label="−" a11y="Fewer" onPress={() => step(-1)} />
        <RText style={[styles.big, { color: ink.text }]} accessibilityLiveRegion="polite">
          {goal}
        </RText>
        <RoundButton ink={ink} label="+" a11y="More" onPress={() => step(1)} />
      </View>
      <RText style={[styles.p, { color: ink.text2 }]}>{words.goal.unit}</RText>
      <RText style={[styles.p, { color: ink.text2 }]}>{goalLine(goal, recap.workouts)}</RText>
      <View style={{ flex: 1 }} />
      <BigButton
        ink={ink}
        label={words.goal.set}
        onPress={() => {
          void save(goal).catch(ignore);
          onNext();
        }}
      />
      <Pressable onPress={onNext} style={styles.btn2} accessibilityRole="button">
        <RText style={[styles.btn2Text, { color: ink.text2 }]}>{words.goal.skip}</RText>
      </Pressable>
      <RText style={[styles.fine, { color: ink.text2 }]}>{words.goal.fine}</RText>
    </>
  );
}

/** The trail card: dark slate to copper in both themes, white words. */
/** The live trail card: as wide as fits above the buttons (share-v2), scrolling only when large text needs it. */
/** The card scroll's top and bottom padding (styles.cardScroll). */
const CARD_SCROLL_PAD = 20;

function CardStage({ card, onTap }: { card: RecapTrailCard; onTap: (x: number) => void }) {
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(340, width - 40);
  const [room, setRoom] = useState(0);
  const [cardWidth, setCardWidth] = useState(maxWidth);
  useEffect(() => setCardWidth(maxWidth), [maxWidth, room]);
  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={styles.cardScroll}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setRoom(Math.max(0, e.nativeEvent.layout.height - CARD_SCROLL_PAD))}
    >
      <Pressable onPress={(e) => onTap(e.nativeEvent.pageX)} accessible={false}>
        <View
          onLayout={(e) => {
            const next = fitCardWidth({ maxWidth, minWidth: Math.min(maxWidth, 220), available: room, measured: e.nativeEvent.layout });
            // Only ever narrower for this room, so the measuring can't swing back and forth.
            if (next < cardWidth - 1) setCardWidth(next);
          }}
        >
          <TrailCard card={card} width={cardWidth} />
        </View>
      </Pressable>
    </ScrollView>
  );
}

function TrailCard({ card, width, saved }: { card: RecapTrailCard; width: number; saved?: boolean }) {
  const src = card.mascot ? mascotImage(card.mascot, 'dark') : summitOwl;
  // A picture: the same on screen, saved and posted (large text split its words and cut the footer).
  return (
    <FixedText.Provider value>
      <View style={[styles.pc, { width }]} accessible accessibilityLabel={`${card.kicker}. ${card.name}. ${card.about}. ${card.cells.map((c) => `${c.value} ${c.label.toLowerCase()}`).join(', ')}.`}>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id="pc" x1="0" y1="0" x2="0.3" y2="1">
              <Stop offset="0" stopColor={RECAP_CARD.stops[0]} />
              <Stop offset="0.45" stopColor={RECAP_CARD.stops[1]} />
              <Stop offset="1" stopColor={RECAP_CARD.stops[2]} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#pc)" />
        </Svg>
        {/* A plain round View, not an SVG circle: Android stretched the 100%-sized SVG into an oval. */}
        <View style={[styles.pcGlow, { backgroundColor: RECAP_CARD.glow }]} />
        <View style={{ height: width * TRAIL_CARD_PICTURE, alignItems: 'center', justifyContent: 'center' }}>{src ? <Image source={src} style={{ width: width * 0.55, height: width * 0.55 }} resizeMode="contain" /> : null}</View>
        <View style={styles.pcText}>
          <RText style={[styles.pcKicker, { color: RECAP_CARD.kicker }]}>{card.kicker.toUpperCase()}</RText>
          <RText style={styles.pcName}>{card.name}</RText>
          <RText style={styles.pcAbout}>{card.about}</RText>
        </View>
        <View style={styles.pcGrid}>
          {card.cells.map((c) => (
            <View key={c.label} style={styles.pcCell}>
              <RText style={styles.pcValue}>{c.value}</RText>
              <RText style={styles.pcLabel}>{c.label}</RText>
            </View>
          ))}
        </View>
        <View style={styles.pcFoot}>
          <Image source={owlHead} style={{ width: 20, height: 20, borderRadius: 5 }} />
          <RText style={styles.pcBrand}>{card.brand}</RText>
          <RText style={[styles.pcBrand, { marginLeft: 'auto', fontSize: 11, letterSpacing: 1.5 }]}>{saved ? card.site.toUpperCase() : card.footer}</RText>
        </View>
      </View>
    </FixedText.Provider>
  );
}

/** The still picture Save and Share use: 1080 × 1920, the stage without buttons, never a date or a name. */
type SavedProps = { ref: React.RefObject<HostInstance | null>; stage: RecapStage; words: RecapWords; card: RecapTrailCard; recap: YearRecap; ink: RecapInk; scheme: 'light' | 'dark'; sky: RecapSky };

function SavedFrame({ ref, stage, words, card, recap, ink, scheme, sky }: SavedProps) {
  const w = SAVED_STORY_PX.width / PixelRatio.get();
  const h = SAVED_STORY_PX.height / PixelRatio.get();
  return (
    <FixedText.Provider value>
      <View ref={ref} collapsable={false} style={{ width: w, height: h }}>
        <Sky sky={sky} scheme={scheme}>
          <View style={[styles.fill, { padding: 26, paddingTop: 70, alignItems: 'center', gap: 12 }]}>
            {stage === 'base' ? (
              <>
                <RText style={[styles.p, { color: ink.text2 }]}>{words.base.saved.kicker}</RText>
                <Heading ink={ink} heading={words.base.saved.heading} accent={words.base.saved.accent} big />
                <Obj>
                  <FlagArt width={w - 100} height={(w - 100) * 0.7} ink={ink} />
                </Obj>
                <RText style={[styles.p, { color: ink.text2 }]}>{words.base.saved.line}</RText>
              </>
            ) : stage === 'card' ? (
              <>
                <TrailCard card={card} width={w - 40} saved />
                {card.savedNote ? <RText style={[styles.fine, { color: ink.text2 }]}>{card.savedNote}</RText> : null}
              </>
            ) : (
              <View style={styles.stageBody}>
                <StageBody stage={stage} words={words} recap={recap} ink={ink} scheme={scheme} revealed onNext={ignore} />
              </View>
            )}
            {stage === 'card' ? null : (
              <View style={styles.savedFoot}>
                <Image source={owlHead} style={{ width: 20, height: 20, borderRadius: 5 }} />
                <RText style={[styles.small, { color: ink.text, fontFamily: SANS8 }]}>Sovafit · my {recap.year} climb</RText>
              </View>
            )}
          </View>
        </Sky>
      </View>
    </FixedText.Provider>
  );
}

function Sky({ sky, scheme, children }: { sky: RecapSky; scheme: 'light' | 'dark'; children: ReactNode }) {
  const [top, bottom] = RECAP_SKIES[scheme === 'dark' ? 'dark' : 'light'][sky];
  return (
    <View style={styles.fill}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} />
            <Stop offset="1" stopColor={bottom} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#sky)" />
      </Svg>
      {children}
    </View>
  );
}

function TopRow({ ink, title, onClose, paused, onPause, muted, onMute }: { ink: RecapInk; title: string; onClose: () => void; paused?: boolean; onPause?: () => void; muted?: boolean; onMute?: () => void }) {
  return (
    <View style={styles.vtop}>
      <View style={styles.who}>
        <Image source={owlHead} style={[styles.whoImg, { backgroundColor: ink.chip }]} accessible={false} />
        <RText style={[styles.whoText, { color: ink.text }]}>{title}</RText>
      </View>
      {onMute ? (
        <Pressable onPress={onMute} style={[styles.ib, { backgroundColor: ink.chip }]} accessibilityRole="button" accessibilityLabel={muted ? 'Sound off. Turn on' : 'Sound on. Mute'} hitSlop={6}>
          <SoundIcon muted={muted === true} color={ink.text} />
        </Pressable>
      ) : null}
      {onPause ? <IconCircle ink={ink} label={paused ? '▶' : 'II'} a11y={paused ? 'Play' : 'Pause'} onPress={onPause} /> : null}
      <Pressable onPress={onClose} style={[styles.ib, { backgroundColor: ink.chip }]} accessibilityRole="button" accessibilityLabel="Close" hitSlop={6}>
        <CloseIcon size={14} color={ink.text} />
      </Pressable>
    </View>
  );
}

function Walk({ ink, progress }: { ink: RecapInk; progress: number }) {
  const [w, setW] = useState(0);
  return (
    <View style={styles.walk} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible={false}>
      <Svg width={w} height={40} style={StyleSheet.absoluteFill}>
        <Line x1={0} y1={30} x2={w} y2={30} stroke={ink.text} strokeOpacity={0.35} strokeWidth={2} strokeDasharray="2 6" strokeLinecap="round" />
      </Svg>
      <Image source={owlHead} style={{ position: 'absolute', left: Math.max(0, progress * (w - 28)), top: 2, width: 28, height: 28 }} />
    </View>
  );
}

function CardActions({ ink, onSave, onShare, onAgain }: { ink: RecapInk; onSave: () => void; onShare: () => void; onAgain: () => void }) {
  return (
    <View style={styles.cardActs}>
      {Platform.OS === 'ios' ? (
        <>
          <IconCircle ink={ink} label="↓" a11y="Save" onPress={onSave} />
          <Pressable onPress={onShare} style={[styles.darkPill, { backgroundColor: ink.text }]} accessibilityRole="button">
            <RText style={[styles.darkPillText, { color: ink === RECAP_INK.dark ? RECAP_FIXED.onDarkButton : RECAP_FIXED.onLightButton }]}>Share</RText>
          </Pressable>
        </>
      ) : (
        <Pressable onPress={onSave} style={[styles.darkPill, { backgroundColor: ink.text }]} accessibilityRole="button">
          <RText style={[styles.darkPillText, { color: ink === RECAP_INK.dark ? RECAP_FIXED.onDarkButton : RECAP_FIXED.onLightButton }]}>Save</RText>
        </Pressable>
      )}
      <IconCircle ink={ink} label="↻" a11y="Watch again" onPress={onAgain} />
    </View>
  );
}

function SoundIcon({ muted, color }: { muted: boolean; color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d="M4 9h4l5-4v14l-5-4H4z" fill={color} />
      {muted ? <Path d="M17 9l5 6M22 9l-5 6" /> : <Path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13" />}
    </Svg>
  );
}

const Obj = ({ children }: { children: ReactNode }) => <View style={styles.obj}>{children}</View>;

function Heading({ ink, heading, accent, big, left }: { ink: RecapInk; heading: string; accent: string | null; big?: boolean; left?: boolean }) {
  return (
    <RText style={[big ? styles.headBig : styles.line, left ? styles.left : null, { color: ink.text }]} accessibilityRole="header">
      {heading}
      {accent ? (
        <>
          {'\n'}
          <RText style={{ color: ink.accent }}>{accent}</RText>
        </>
      ) : null}
    </RText>
  );
}

function Big({ ink, big, unit, left }: { ink: RecapInk; big: string; unit: string | null; left?: boolean }) {
  return (
    <RText style={[styles.big, left ? styles.left : null, { color: ink.text }]} adjustsFontSizeToFit numberOfLines={1}>
      {big}
      {unit ? <RText style={[styles.bigUnit, { color: ink.text2 }]}> {unit}</RText> : null}
    </RText>
  );
}

const Chip = ({ ink, label }: { ink: RecapInk; label: string }) => (
  <View style={[styles.chip, { backgroundColor: ink.chip }]}>
    <RText style={[styles.chipText, { color: ink.text }]}>{label}</RText>
  </View>
);

const Pill = ({ ink, label, onPress }: { ink: RecapInk; label: string; onPress: () => void }) => (
  <Pressable onPress={onPress} style={[styles.pill, { backgroundColor: ink.chip }]} accessibilityRole="button" hitSlop={6}>
    <RText style={[styles.pillText, { color: ink.text }]}>{label === 'Save' ? `↓  ${label}` : label}</RText>
  </Pressable>
);

const BigButton = ({ ink, label, onPress }: { ink: RecapInk; label: string; onPress: () => void }) => (
  <Pressable onPress={onPress} style={[styles.btn, { backgroundColor: ink.text }]} accessibilityRole="button">
    <RText style={[styles.btnText, { color: ink === RECAP_INK.dark ? RECAP_FIXED.onDarkButton : RECAP_FIXED.onLightButton }]}>{label}</RText>
  </Pressable>
);

const IconCircle = ({ ink, label, a11y, onPress }: { ink: RecapInk; label: string; a11y: string; onPress: () => void }) => (
  <Pressable onPress={onPress} style={[styles.ib, { backgroundColor: ink.chip }]} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={6}>
    <RText style={[styles.ibText, { color: ink.text }]}>{label}</RText>
  </Pressable>
);

const RoundButton = ({ ink, label, a11y, onPress }: { ink: RecapInk; label: string; a11y: string; onPress: () => void }) => (
  <Pressable onPress={onPress} style={[styles.round, { backgroundColor: ink.chip }]} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={8}>
    <RText style={[styles.roundText, { color: ink.text }]}>{label}</RText>
  </Pressable>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30 },
  padX: { paddingHorizontal: 22 },
  introBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 26 },
  bars: { flexDirection: 'row', gap: 3, paddingHorizontal: 12 },
  bar: { flex: 1, height: 3, borderRadius: 2, overflow: 'hidden' },
  // Above the Paused veil, so Mute and Pause still work while paused (the veil resumed on every tap).
  vtop: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 9, paddingLeft: 14, paddingRight: 10, zIndex: 6 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  whoImg: { width: 28, height: 28, borderRadius: 14 },
  whoText: { fontFamily: SANS8, fontSize: 13 },
  ib: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  ibText: { fontFamily: SANS8, fontSize: 14 },
  stagePill: { alignSelf: 'center', marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingVertical: 6, paddingLeft: 6, paddingRight: 14, zIndex: 3 },
  stageNum: { fontFamily: SANS8, fontSize: 11.5, letterSpacing: 0.5, borderRadius: 999, overflow: 'hidden', paddingVertical: 3, paddingHorizontal: 9 },
  stageText: { fontFamily: SANS8, fontSize: 11.5, letterSpacing: 1.1 },
  gnum: { position: 'absolute', right: -18, top: 150, fontFamily: SANS8, fontSize: 300, lineHeight: 300, letterSpacing: -18 },
  body: { flex: 1, zIndex: 3 },
  stageBody: { flex: 1, alignItems: 'center', gap: 10, paddingTop: 20, paddingHorizontal: 26 },
  cardFoot: { gap: 10, paddingBottom: 12, paddingHorizontal: 22, alignItems: 'center' },
  cardScroll: { flexGrow: 1, alignItems: 'center', paddingTop: 12, paddingBottom: 8 },
  pcGlow: { position: 'absolute', top: 10, alignSelf: 'center', width: 220, height: 220, borderRadius: 110, opacity: 0.35 },
  stageScroll: { flexGrow: 1, alignItems: 'center', gap: 10, paddingTop: 20, paddingHorizontal: 26, paddingBottom: 8 },
  line: { fontFamily: SERIF, fontSize: 30, lineHeight: 35, textAlign: 'center' },
  headBig: { fontFamily: SERIF, fontSize: 46, lineHeight: 52, textAlign: 'center' },
  left: { alignSelf: 'stretch', textAlign: 'left' },
  big: { fontFamily: SANS8, fontSize: 84, lineHeight: 88, letterSpacing: -3, textAlign: 'center', fontVariant: ['tabular-nums'] },
  bigUnit: { fontFamily: SANS8, fontSize: 26, letterSpacing: 0 },
  p: { fontFamily: SANS7, fontSize: 16.5, lineHeight: 22, textAlign: 'center', maxWidth: 330 },
  small: { fontFamily: SANS7, fontSize: 13 },
  fine: { fontFamily: SANS7, fontSize: 12.5, lineHeight: 17, textAlign: 'center', maxWidth: 320 },
  obj: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', minHeight: 120 },
  hippo: { width: 260, height: 260, alignSelf: 'flex-end', marginRight: -60 },
  jumps: { alignSelf: 'stretch', gap: 8 },
  jump: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14, gap: 10 },
  jumpName: { fontFamily: SANS8, fontSize: 15.5 },
  jumpGain: { fontFamily: SANS8, fontSize: 17 },
  bars3: { alignSelf: 'stretch', gap: 14, marginVertical: 'auto' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  chip: { borderRadius: 999, paddingVertical: 7, paddingHorizontal: 13 },
  chipText: { fontFamily: SANS8, fontSize: 14 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  roundText: { fontFamily: SANS8, fontSize: 22 },
  walk: { height: 40, marginHorizontal: 14, zIndex: 3 },
  act: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingTop: 4, paddingBottom: 10, minHeight: 58, zIndex: 3 },
  pill: { minHeight: 40, paddingVertical: 8, paddingHorizontal: 17, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: SANS8, fontSize: 14 },
  btn: { minHeight: 54, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  btnText: { fontFamily: SANS8, fontSize: 16.5 },
  btn2: { height: 44, alignItems: 'center', justifyContent: 'center' },
  btn2Text: { fontFamily: SANS8, fontSize: 15 },
  cardActs: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  darkPill: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  darkPillText: { fontFamily: SANS8, fontSize: 15 },
  paused: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5, backgroundColor: RECAP_FIXED.veil, alignItems: 'center', justifyContent: 'center' },
  pausedPill: { backgroundColor: RECAP_FIXED.pausedPill, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 20 },
  pausedText: { color: RECAP_FIXED.white, fontFamily: SANS8, fontSize: 15 },
  toast: { position: 'absolute', alignSelf: 'center', zIndex: 6, backgroundColor: RECAP_FIXED.toast, borderRadius: 999, paddingVertical: 11, paddingHorizontal: 18 },
  toastText: { color: RECAP_FIXED.toastText, fontFamily: SANS8, fontSize: 14 },
  pc: { borderRadius: 28, overflow: 'hidden' },
  pcText: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 14, alignItems: 'center' },
  pcKicker: { fontFamily: SANS8, fontSize: 11.5, letterSpacing: 1.6 },
  pcName: { fontFamily: SERIF, fontSize: 32, lineHeight: 36, color: RECAP_FIXED.white, textAlign: 'center', marginTop: 2, marginBottom: 4 },
  pcAbout: { fontFamily: SANS7, fontSize: 13.5, color: RECAP_FIXED.white, textAlign: 'center', maxWidth: 280 },
  pcGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, rowGap: 10 },
  pcCell: { width: '50%', paddingRight: 8 },
  pcValue: { fontFamily: SANS8, fontSize: 20, color: RECAP_FIXED.white },
  pcLabel: { fontFamily: SANS8, fontSize: 11.5, color: RECAP_FIXED.white, letterSpacing: 0.6 },
  pcFoot: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16 },
  pcBrand: { fontFamily: SANS8, fontSize: 13, color: RECAP_FIXED.white },
  savedFoot: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingBottom: 24 },
});
