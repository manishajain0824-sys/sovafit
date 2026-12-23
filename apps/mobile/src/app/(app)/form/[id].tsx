import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { KeyboardAvoid } from '@/components/ui/keyboard-avoid';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  answeredCount,
  firstMissing,
  firstMissingInForm,
  isAnswered,
  parseFormDoc,
  shownQuestions,
  whereItHurtsAfter,
  type FormDoc,
} from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { CloudIcon, ClockIcon, FormIcon, LockIcon, TickIcon } from '@/components/forms/form-icons';
import { FollowUp, QuestionBlock } from '@/components/forms/questions';
import { WhereItHurts } from '@/components/forms/where-it-hurts';
import { Button, Card } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { CloseButton } from '@/components/ui/nav-buttons';
import { formBarColors, formEditLink, formHeaderTitle, formNoteBox, formNumberBadge, formRoundBack, formSavedText, painterSpinnerColor } from '@/components/ui/painter-logger';
import { ladderText, painterCardStyle } from '@/components/ui/painter-style';
import { useLargeText } from '@/lib/use-large-text';
import {
  afterSendText,
  allDoneTitle,
  answeredLabel,
  barFill,
  formMinutesLabel,
  headerSub,
  nextLabel,
  openingStep,
  progressAfter,
  questionsLabel,
  reviewIntro,
  sendLabel,
  sentNotice,
  type FormStep,
} from '@/lib/forms-logic';
import { coachFirst } from '@/lib/tasks-logic';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useForm, useFormNotice } from '@/lib/use-forms';
import { useSession } from '@/lib/session';
import { fetchFirstName, readCachedFirstName } from '@/lib/today-api';
import { contentMaxWidth, palette, pressedOpacity, space } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';
import { APP_STORE } from '@/lib/platform-copy';

/**
 * A form from the coach (boards QN6, QN7), opened from the Today tile or its push (/form/<id>). Before any answer: the
 * start screen (the coach's note, the sections, about how long). Then one section per screen with a progress bar;
 * every tap is saved (form-queue.ts, offline too) and "Saved" shows once the server has it. Next is blocked only by an
 * empty required question. × asks "Finish later?"; the review lists the sections and sends the form, which locks it.
 * Answers are health data: nothing here is sent to analytics or logs.
 */
export default function FormScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const f = useForm(id);
  const notice = useFormNotice();
  const doc = useMemo(() => (f.form ? parseFormDoc(f.form.snapshot) : null), [f.form]);
  const coach = useCoachProfile();
  const coachName = coachFirst(coach?.name);
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const firstName = useCachedLoad(
    userId,
    () => (userId ? readCachedFirstName(userId) : Promise.resolve(null)),
    () => (userId ? fetchFirstName(userId) : Promise.resolve(null)),
    0,
  ).data;

  const [step, setStep] = useState<FormStep | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // The form as it was when the screen opened: sent before (locked), or still to fill in.
  const [lockedAtOpen, setLockedAtOpen] = useState<boolean | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const positions = useRef<Record<string, number>>({});

  // Where the form opens, once it is known (the saved copy or the server's).
  useEffect(() => {
    if (step || !doc || !f.form || !f.settled) return;
    setLockedAtOpen(f.submitted);
    const started = f.form.status !== 'sent' || f.progress > 0 || Object.keys(f.answers).length > 0;
    setStep(openingStep(doc, started, f.progress));
  }, [doc, f.form, f.settled, f.submitted, f.progress, f.answers, step]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/today'));

  const go = (next: FormStep) => {
    setMissing(null);
    setStep(next);
    positions.current = {};
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  if (f.status === 'loading' && !f.form) return <Shell onClose={leave} title="" sub="" busy />;
  if (!f.form || f.status === 'missing') {
    return (
      <Shell onClose={leave} title="" sub="">
        <Message
          testID="form-missing"
          title={f.status === 'missing' ? 'This form isn’t here any more' : 'Couldn’t open this form'}
          body={f.status === 'missing' ? 'Your coach may have taken it back. Nothing else to do.' : 'Check your connection and try again.'}
        />
      </Shell>
    );
  }
  if (!doc || doc.sections.length === 0) {
    return (
      <Shell onClose={leave} title={f.form.name} sub="">
        <Message
          testID="form-unreadable"
          title="This form can’t open on this phone"
          body={`Update Sovafit from ${APP_STORE}, or ask your coach to send it again.`}
        />
      </Shell>
    );
  }
  if (lockedAtOpen) {
    return (
      <Shell onClose={leave} title={f.form.name} sub="Sent">
        <Message testID="form-sent" title={`Sent to ${coachName ?? 'your coach'}`} body={afterSendText(coachName)} />
      </Shell>
    );
  }
  if (!step) return <Shell onClose={leave} title={f.form.name} sub="" busy />;

  const answers = f.answers;
  const form = f.form;

  function next(index: number) {
    const section = doc!.sections[index];
    const m = firstMissing(doc!, section, answers);
    if (m) {
      setMissing(m.id);
      const y = positions.current[m.id];
      if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - space[4]), animated: true });
      return;
    }
    const p = progressAfter(f.progress, index);
    if (p > f.progress) f.setProgress(p);
    go(index + 1 < doc!.sections.length ? { kind: 'section', index: index + 1 } : { kind: 'review' });
  }

  function send() {
    const m = firstMissingInForm(doc!, answers);
    if (m) {
      go({ kind: 'section', index: m.section });
      setMissing(m.question.id);
      return;
    }
    // Queued behind every answer before it, so it reaches the server last; Today hides the tile at once.
    f.submit();
    notice.show(sentNotice(coachName, f.saveState === 'offline'));
    leave();
  }

  const close = () => (step.kind === 'intro' ? leave() : setAsking(true));

  let body: React.ReactNode;
  let footer: React.ReactNode;
  if (step.kind === 'intro') {
    body = <Intro doc={doc} name={form.name} note={form.note} coachName={coachName} coachFull={coach?.name ?? null} avatarUrl={coach?.avatarUrl ?? null} />;
    footer = <Button testID="form-start" title="Start" onPress={() => go({ kind: 'section', index: 0 })} />;
  } else if (step.kind === 'section') {
    const index = step.index;
    const section = doc.sections[index];
    const shown = shownQuestions(doc, section, answers);
    // A Yes to "Any pain or limits right now?": "Show us where" on the body figure, under its written follow-up.
    const whereAfter = whereItHurtsAfter(doc, section, answers);
    body = (
      <>
        <Text testID="form-section-title" style={styles.bigTitle} accessibilityRole="header">
          {section.title}
        </Text>
        {section.help ? (
          <Text testID="form-section-help" style={styles.sectionHelp}>
            {section.help}
          </Text>
        ) : null}
        {shown.map((q) => {
          const block = (
            <QuestionBlock
              question={q}
              answer={answers[q.id]}
              onAnswer={(v) => f.answer(q.id, v)}
              missing={missing === q.id && !isAnswered(q, answers[q.id])}
            />
          );
          return (
            <View
              key={q.id}
              style={styles.questionGap}
              onLayout={(e: LayoutChangeEvent) => {
                positions.current[q.id] = e.nativeEvent.layout.y;
              }}
            >
              {q.showIf ? <FollowUp>{block}</FollowUp> : block}
              {q.id === whereAfter ? (
                <View style={styles.questionGap}>
                  <WhereItHurts coachFirstName={coachName} />
                </View>
              ) : null}
            </View>
          );
        })}
      </>
    );
    footer = (
      <View style={styles.footRow}>
        {index > 0 ? <RoundBack onPress={() => go({ kind: 'section', index: index - 1 })} /> : null}
        <View style={styles.flex}>
          <Button testID="form-next" title={nextLabel(doc, index)} onPress={() => next(index)} />
        </View>
      </View>
    );
  } else {
    body = <Review doc={doc} answers={answers} firstName={firstName} coachName={coachName} onEdit={(i) => go({ kind: 'section', index: i })} />;
    footer = <Button testID="form-send" title={sendLabel(coachName)} onPress={send} />;
  }

  return (
    <Shell
      onClose={close}
      title={form.name}
      sub={headerSub(doc, step)}
      saved={step.kind === 'intro' ? null : f.saveState}
      bar={step.kind === 'intro' ? null : barFill(doc, step, answers)}
      footer={footer}
      scrollRef={scroll}
      notice={f.refused ? 'This form can’t be changed any more. Your coach may have taken it back.' : null}
    >
      {body}
      <FinishLaterSheet
        visible={asking}
        onLater={() => {
          setAsking(false);
          leave();
        }}
        onKeepGoing={() => setAsking(false)}
      />
    </Shell>
  );
}

/** The frame: × top-left, the form's name and the step in the middle, "Saved" top-right, the bar, then the content. */
function Shell({
  onClose,
  title,
  sub,
  saved = null,
  bar = null,
  footer,
  busy = false,
  scrollRef,
  notice = null,
  children,
}: {
  onClose: () => void;
  title: string;
  sub: string;
  saved?: 'saved' | 'saving' | 'offline' | null;
  bar?: number[] | null;
  footer?: React.ReactNode;
  busy?: boolean;
  scrollRef?: React.RefObject<ScrollViewInstance | null>;
  notice?: string | null;
  children?: React.ReactNode;
}) {
  const { text, scheme } = useTheme();
  const largeText = useLargeText();
  const barColors = formBarColors(scheme);
  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <CloseButton testID="form-close" accessibilityLabel="Close" onPress={onClose} />
        <View style={styles.headerText}>
          <Text testID="form-title" numberOfLines={largeText ? undefined : 1} style={[styles.headerTitle, formHeaderTitle(scheme)]}>
            {title}
          </Text>
          {sub ? (
            <Text testID="form-sub" style={[text('caption'), styles.headerSub]}>
              {sub}
            </Text>
          ) : null}
        </View>
        <View style={styles.saved} accessibilityLiveRegion="polite">
          {saved ? <SavedMark state={saved} /> : null}
        </View>
      </View>
      {bar ? (
        <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Divider edge="bottom" />
          {bar.map((fill, i) => (
            <View key={i} style={[styles.barSeg, barColors.track]}>
              <View style={[styles.barFill, barColors.fill, { width: `${Math.round(fill * 100)}%` }]} />
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.headerGap} />
      )}
      {/* With a footer, safeBottom keeps it clear of the home indicator while the keyboard is down and straight on the
          keyboard when it is up (adding the inset in the footer as well left a 34 pt gap above the keyboard). */}
      <KeyboardAvoid style={styles.fill} safeBottom={Boolean(footer)}>
        {busy ? (
          <View style={styles.centre}>
            <ActivityIndicator color={painterSpinnerColor(scheme)} accessibilityLabel="Loading" />
          </View>
        ) : (
          <ScrollView ref={scrollRef} style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.column}>
              {notice ? (
                <View testID="form-refused" style={[painterCardStyle('l1', scheme), styles.notice]}>
                  <Text style={text('body')}>{notice}</Text>
                </View>
              ) : null}
              {children}
            </View>
          </ScrollView>
        )}
        {footer ? (
          <View style={[styles.footer, { paddingBottom: space[3] }]}>
            <Divider edge="top" />
            <View style={styles.column}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

function SavedMark({ state }: { state: 'saved' | 'saving' | 'offline' }) {
  const { text, scheme } = useTheme();
  const label = state === 'saved' ? 'Saved' : state === 'saving' ? 'Saving…' : 'Offline, will sync';
  return (
    <View testID={`form-${state}`} style={styles.savedRow} accessibilityLabel={label}>
      {state === 'saved' ? <CloudIcon size={13} color={palette.text2} /> : null}
      <Text style={[text('caption'), styles.savedText, formSavedText(scheme)]}>{label}</Text>
    </View>
  );
}

function Message({ title, body, testID }: { title: string; body: string; testID: string }) {
  const { text, scheme } = useTheme();
  // A card per state (mockup f5); "Sent" is the screen's hero.
  return (
    <View testID={testID} style={[painterCardStyle(testID === 'form-sent' ? 'hero' : 'l1', scheme), styles.message]}>
      <Text style={ladderText('cardTitle', scheme)}>{title}</Text>
      <Text style={text('body')}>{body}</Text>
    </View>
  );
}

function Intro({
  doc,
  name,
  note,
  coachName,
  coachFull,
  avatarUrl,
}: {
  doc: FormDoc;
  name: string;
  note: string;
  coachName: string | null;
  coachFull: string | null;
  avatarUrl: string | null;
}) {
  const { text, scheme } = useTheme();
  const noteBox = formNoteBox(scheme);
  return (
    <View testID="form-intro">
      {/* The intro card is the screen's hero (mockup f1): the form's name, how long, and the coach's note. */}
      <Card variant="hero">
      <View style={styles.bigIcon}>
        <FormIcon size={28} />
      </View>
      <Text style={[styles.bigTitle, styles.introTitle]} accessibilityRole="header">
        {name}
      </Text>
      <View style={styles.meta}>
        <View style={styles.metaItem}>
          <ClockIcon size={15} color={palette.text2} />
          <Text style={[text('body'), styles.metaText]}>{formMinutesLabel(doc)}</Text>
        </View>
        <View style={styles.metaItem}>
          <CloudIcon size={15} color={palette.text2} />
          <Text style={[text('body'), styles.metaText]}>Saves as you go</Text>
        </View>
      </View>
      {note.trim() ? (
        <View testID="form-note" style={[styles.noteBox, noteBox.box]}>
          <View style={styles.noteHead}>
            <CoachAvatar name={coachFull || 'Coach'} url={avatarUrl} size={24} />
            <Text style={[text('caption'), styles.noteWho, noteBox.who]}>{coachName ?? 'Your coach'}</Text>
          </View>
          <Text style={[text('body'), styles.noteText]}>{note.trim()}</Text>
        </View>
      ) : null}
      </Card>
      <View style={styles.sectionList}>
        {doc.sections.map((s, i) => (
          <Card key={s.id} variant="row" style={styles.sectionRow}>
            <View style={[styles.num, formNumberBadge(false, scheme).box]}>
              <Text style={[styles.numText, formNumberBadge(false, scheme).text]}>{i + 1}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.sectionName}>{s.title}</Text>
              <Text style={[text('caption'), styles.sectionCount]}>{questionsLabel(s.questions.length)}</Text>
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

function Review({
  doc,
  answers,
  firstName,
  coachName,
  onEdit,
}: {
  doc: FormDoc;
  answers: Parameters<typeof answeredCount>[2];
  firstName: string | null;
  coachName: string | null;
  onEdit: (index: number) => void;
}) {
  const { text, scheme } = useTheme();
  const noteBox = formNoteBox(scheme);
  return (
    <View testID="form-review">
      <Text style={styles.bigTitle} accessibilityRole="header">
        {allDoneTitle(firstName)}
      </Text>
      <Text style={[text('body'), styles.reviewIntro]}>{reviewIntro(coachName)}</Text>
      <View style={styles.sectionList}>
        {doc.sections.map((s, i) => {
          const done = firstMissing(doc, s, answers) === null;
          return (
            <Card key={s.id} testID={`review-section-${i}`} variant="row" style={styles.sectionRow}>
              <View style={[styles.num, formNumberBadge(done, scheme).box]}>
                {done ? <TickIcon size={16} color={formNumberBadge(true, scheme).tick} /> : <Text style={[styles.numText, formNumberBadge(false, scheme).text]}>{i + 1}</Text>}
              </View>
              <View style={styles.flex}>
                <Text style={styles.sectionName}>{s.title}</Text>
                <Text style={[text('caption'), styles.sectionCount]}>{answeredLabel(answeredCount(doc, s, answers))}</Text>
              </View>
              <Pressable
                testID={`review-edit-${i}`}
                onPress={() => onEdit(i)}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${s.title}`}
                hitSlop={8}
                style={({ pressed }) => [styles.edit, pressed && styles.pressed]}
              >
                <Text style={[styles.editText, formEditLink(scheme)]}>Edit</Text>
              </Pressable>
            </Card>
          );
        })}
      </View>
      <View style={[styles.noteBox, noteBox.box]}>
        <View style={styles.noteHead}>
          <LockIcon size={12} />
          <Text style={[text('caption'), styles.noteWho, noteBox.who]}>After you send</Text>
        </View>
        <Text style={[text('body'), styles.noteText]}>{afterSendText(coachName)}</Text>
      </View>
    </View>
  );
}

function RoundBack({ onPress }: { onPress: () => void }) {
  const { scheme } = useTheme();
  return (
    <Pressable
      testID="form-back"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Previous section"
      style={({ pressed }) => [styles.roundBack, formRoundBack(scheme), pressed && styles.pressed]}
    >
      <ChevronIcon direction="left" size={18} />
    </Pressable>
  );
}

/** "Finish later?" (QN7): her answers are saved; Today picks it up. */
function FinishLaterSheet({ visible, onLater, onKeepGoing }: { visible: boolean; onLater: () => void; onKeepGoing: () => void }) {
  const { text } = useTheme();
  const bottom = useSafeAreaInsets().bottom;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onKeepGoing}>
      <View style={styles.dimWrap}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Keep going" onPress={onKeepGoing}>
          <View style={styles.dim} />
        </Pressable>
        <View testID="finish-later-sheet" style={[styles.sheet, { paddingBottom: space[6] + bottom }]}>
          <View style={styles.column}>
            <View style={styles.grab} />
            <View style={styles.sheetHead}>
              <Text style={[styles.sheetTitle, styles.flex]} accessibilityRole="header">
                Finish later?
              </Text>
              <CloseButton testID="finish-later-close" accessibilityLabel="Keep going" onPress={onKeepGoing} />
            </View>
            <Text style={[text('body'), styles.sheetBody]}>Your answers are saved. Pick up from Today.</Text>
            <View style={styles.sheetButtons}>
              <Button testID="finish-later" title="Finish later" onPress={onLater} />
              <Button testID="keep-going" variant="secondary" title="Keep going" onPress={onKeepGoing} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1, minWidth: 0 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: pressedOpacity },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], paddingTop: space[1], paddingBottom: space[2] },
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: { fontFamily: fontFamilyFor('sans', 800), fontSize: 16, color: palette.text },
  headerSub: { fontFamily: fontFamilyFor('sans', 700), fontSize: 13 },
  headerGap: { height: 0 },
  // The same 16 pt from the edge as the content (b11 review: "Saved" sat tighter than the × on the left).
  saved: { width: 76, alignItems: 'flex-end', paddingRight: space[1] },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  savedText: { fontFamily: fontFamilyFor('sans', 800), color: palette.text, textAlign: 'right' },
  bar: { flexDirection: 'row', gap: 4, paddingHorizontal: space[4], paddingBottom: space[2.5] },
  barSeg: { flex: 1, height: 6, borderRadius: 3, backgroundColor: palette.divider, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: palette.meter },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: space[4], paddingTop: space[3.5], paddingBottom: space[8] },
  column: { width: '100%', maxWidth: contentMaxWidth },
  notice: { padding: space[3], marginBottom: space[3] },
  footer: { alignItems: 'center', paddingHorizontal: space[4], paddingTop: space[3], backgroundColor: palette.bg },
  footRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  roundBack: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  // The form's big title in the serif (UI rules §1.10).
  bigTitle: { fontFamily: fontFamilyFor('serif', 700), fontSize: 28, lineHeight: 34, color: palette.text },
  // The coach's optional section help line (questionnaire drawing `.shelp`); absent = no line, no gap.
  sectionHelp: { fontFamily: fontFamilyFor('sans', 500), fontSize: 15, lineHeight: 22, color: palette.text },
  questionGap: { marginTop: 18 },
  message: { gap: space[2], marginTop: space[3] },
  bigIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  introTitle: { marginTop: 14 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontFamily: fontFamilyFor('sans', 700), fontSize: 14 },
  // The coach's words on the soft copper tint, like the coach's side of the chat (review, build 12).
  noteBox: { backgroundColor: palette.mine, borderRadius: 14, paddingVertical: space[3], paddingHorizontal: space[3.5], marginTop: space[3] },
  noteHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  noteWho: { fontFamily: fontFamilyFor('sans', 800), color: palette.copperText },
  noteText: { lineHeight: 21 },
  sectionList: { marginTop: space[3], gap: 10 },
  sectionRow: { gap: space[3] },
  num: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 15, color: palette.text },
  sectionName: { fontFamily: fontFamilyFor('sans', 800), fontSize: 16, color: palette.text },
  sectionCount: { fontFamily: fontFamilyFor('sans', 700), fontSize: 13 },
  reviewIntro: { marginTop: 6 },
  edit: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  editText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 14, color: palette.text, textDecorationLine: 'underline' },
  dimWrap: { flex: 1, justifyContent: 'flex-end' },
  dim: { flex: 1, backgroundColor: palette.scrim },
  sheet: { backgroundColor: palette.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: space[4], paddingTop: space[2.5], alignItems: 'center' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: palette.divider, marginBottom: space[3] },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  sheetTitle: { fontFamily: fontFamilyFor('sans', 800), fontSize: 20, color: palette.text },
  sheetBody: { marginTop: 6 },
  sheetButtons: { gap: space[2.5], marginTop: space[4.5] },
});
