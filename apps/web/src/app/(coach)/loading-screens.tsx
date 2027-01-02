import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui';
import { ButtonShape, HeadStrip, LoadingShapes, Lift, Shape, ShapeCard, ShapeRow, TextShape, rowHeights } from '@/components/ui/loading-shapes';
import { COMMUNITY_SUBTITLE, PLANNER_SUBTITLE, PROGRAMS_SUBTITLE, WORKOUTS_SUBTITLE } from './page-subtitles';
import { NotificationBell } from './notifications/bell';
import styles from './loading-screens.module.css';
import messagesStyles from './messages/messages.module.css';
import groupStyles from './messages/group.module.css';
import { cx } from '@/components/ui/cx';
import communityStyles from './community/community.module.css';
import workoutsStyles from './workouts/workouts.module.css';
import exercisesStyles from './exercises/exercises.module.css';
import assessmentsStyles from './assessments/assessments.module.css';
import nutritionStyles from './nutrition/nutrition.module.css';
import clientsStyles from './clients/clients.module.css';
import programsStyles from './programs/programs.module.css';
import plannerStyles from './planner/planner.module.css';
import { MealsShell } from './meals/meals-shell';

/**
 * What coach pages show while they read (C7): the real page title, then grey shapes where the content goes, in
 * the real page's own frame so nothing moves when the page lands. Sizes are the approved drawing's
 * (~/sovafit-ops/feedback/2026-12-24-p7-c7). No text but the title, no spinner, no motion.
 */

/** Title-bar widths (percent of the text column) for the rows, cycled. */
const W: [number, number][] = [[46, 30], [60, 24], [38, 34], [52, 22], [44, 28], [56, 31]];

const both = (phone: ReactNode, wide: ReactNode) => (
  <>
    <span className={styles.phoneOnly}>{phone}</span>
    <span className={styles.wideOnly}>{wide}</span>
  </>
);

/** `n` rows in one card; the first carries the marker the test measures. */
function Rows({
  n,
  lead = 44,
  leadKind = 'square',
  end,
  firstMarker = true,
  heights,
  inset,
  head,
}: {
  n: number;
  lead?: number;
  leadKind?: 'round' | 'square';
  end?: number;
  firstMarker?: boolean;
  /** Row height on [phone, iPad, desktop]: the real page's. */
  heights: [number, number, number];
  inset?: boolean;
  /** Height of the empty strip for column names on [phone, iPad, desktop]; the card then starts above the first row. */
  head?: [number, number, number];
}) {
  return (
    <ShapeCard style={rowHeights(heights)} inset={inset} cardMarker>
      {head ? <HeadStrip h={head} /> : null}
      {Array.from({ length: n }, (_, i) => (
        <ShapeRow key={i} lead={lead} leadKind={leadKind} widths={W[i % W.length]!} end={end} first={firstMarker && i === 0} second={firstMarker && i === 1} />
      ))}
    </ShapeCard>
  );
}

/** The phone header's button shape: the real header row is 48 px high on most pages (44 on Workouts and Exercises). */
const phonePill = (w: number, rowH = 48) => (
  <span style={{ display: 'flex', alignItems: 'center', height: rowH }}>
    <Shape kind="pill" w={w} h={44} />
  </span>
);

const bell = <NotificationBell placement="phone" />;

export function CommunityLoading() {
  return (
    <LoadingShapes>
      <div className={communityStyles.page}>
        <PageHeader
          title="Community"
          subtitle={
            <TextShape text={COMMUNITY_SUBTITLE}>
              {both(
                <span className={styles.stack} style={{ gap: 9 }}>
                  <Shape w={142} h={11} />
                  <Shape w={120} h={10} />
                  <Shape w={133} h={10} />
                </span>,
                <Shape w={420} h={10} />,
              )}
            </TextShape>
          }
          action={
            <>
              {bell}
              <ButtonShape label="Members (8)" />
            </>
          }
        />
        <Shape kind="block" w="100%" h={48} />
        <Lift by={[8, 8, 7]}>
        <div className={communityStyles.feed}>
          {[0, 1, 2].map((i) => (
            <ShapeCard key={i} className={styles.postCard} first={i === 0} second={i === 1}>
              <div className={styles.postHead}>
                <Shape kind="round" w={39} h={39} first={i === 0} />
                <div className={styles.postLines}>
                  <Shape w="40%" h={13} />
                  <Shape w="20%" h={10} />
                </div>
              </div>
              <div className={styles.postBody}>
                <Shape w="96%" h={13} />
                <Shape w="77%" h={12} />
              </div>
            </ShapeCard>
          ))}
        </div>
        </Lift>
      </div>
    </LoadingShapes>
  );
}

export function AssessmentsLoading() {
  return (
    <LoadingShapes>
      <div className={assessmentsStyles.page}>
        <PageHeader title="Assessments" action={bell} />
        <ShapeCard style={{ padding: '18px 16px 16px' }}>
          <div className={styles.stack} style={{ gap: 16 }}>
            <Shape w={156} h={13} />
            {both(
              <>
                <Shape kind="block" w="100%" h={48} />
                <Shape kind="pill" w="100%" h={48} />
                <div style={{ height: 36 }} />
              </>,
              <>
                <Shape kind="block" w="80%" h={48} />
                <div style={{ height: 8 }} />
              </>,
            )}
          </div>
        </ShapeCard>
        <div className={styles.tabsRow} style={{ gap: 24, minHeight: 41, paddingTop: 9, overflow: 'hidden' }}>
          <Shape w={54} h={14} />
          <Shape w={70} h={14} />
          <Shape w={98} h={14} />
          <Shape w={77} h={14} />
        </div>
        <span className={styles.phoneOnly}>
          <Shape kind="block" w="100%" h={48} />
        </span>
        <Lift by={[-4, 72, 8]}>
          <Rows n={6} lead={40} leadKind="round" heights={[91, 63, 57]} inset head={[3, 3, 37]} />
        </Lift>
      </div>
    </LoadingShapes>
  );
}

export function NutritionLoading() {
  return (
    <LoadingShapes>
      <div className={cx(styles.page, nutritionStyles.listPage)}>
        <PageHeader
          title="Nutrition"
          action={
            <>
              {bell}
              {both(<Shape kind="pill" w={84} h={44} />, <Shape kind="pill" w={143} h={44} />)}
            </>
          }
        />
        <Lift by={[6, 6, 6]}>
          <div data-shape-row="first">
            {both(<Shape kind="pill" w="100%" h={50} />, <Shape kind="pill" w={228} h={50} />)}
          </div>
        </Lift>
        <Rows n={5} lead={44} leadKind="square" firstMarker={false} heights={[72, 72, 72]} />
      </div>
    </LoadingShapes>
  );
}

export function WorkoutsLoading() {
  return (
    <LoadingShapes>
      <div className={workoutsStyles.page}>
        <PageHeader
          title="Workouts"
          subtitle={both(null, <TextShape text={WORKOUTS_SUBTITLE}><Shape w={520} h={10} /></TextShape>)}
          action={
            <>
              {bell}
              {both(phonePill(84, 44), <ButtonShape label="+ New workout" size="regular" />)}
            </>
          }
        />
        {both(<Shape kind="pill" w="100%" h={54} />, <Shape kind="pill" w={579} h={53} />)}
        {both(<Shape kind="block" w="100%" h={48} />, <Shape kind="block" w={479} h={48} />)}
        <Lift by={[0, 3, 3]}>
          <Rows n={6} lead={44} leadKind="square" heights={[60, 58, 57]} inset head={[4, 4, 39]} />
        </Lift>
      </div>
    </LoadingShapes>
  );
}

export function ExercisesLoading() {
  return (
    <LoadingShapes>
      <div className={exercisesStyles.page}>
        <PageHeader
          title="Exercises"
          action={
            <>
              {bell}
              {both(phonePill(84, 44), <Shape kind="pill" w={172} h={44} />)}
            </>
          }
        />
        {both(<Shape kind="pill" w="100%" h={54} />, <Shape kind="pill" w={580} h={53} />)}
        {both(
          <>
            <Shape kind="block" w="100%" h={48} />
            <div className={styles.wrap} style={{ marginTop: -8 }}>
              <Shape kind="pill" w={98} h={44} />
              <Shape kind="pill" w={128} h={44} />
              <Shape kind="pill" w={74} h={44} />
            </div>
            <div style={{ marginTop: -5 }}>
              <Rows n={6} lead={44} leadKind="square" end={19} heights={[71, 71, 71]} />
            </div>
          </>,
          <>
            <Shape kind="pill" w={639} h={28} />
            <Shape kind="block" w="100%" h={47} />
            <Shape kind="pill" w={700} h={38} />
            <Shape kind="pill" w={560} h={38} />
            <Lift by={[0, 91, 13]}>
            <div className={styles.two}>
              <Rows n={6} lead={44} leadKind="square" end={18} heights={[64, 64, 64]} />
              <ShapeCard className={styles.detail}>
                <Shape w={220} h={13} />
                <Shape kind="block" w="100%" h={190} />
                <Shape w="95%" h={13} />
                <Shape w="72%" h={13} />
              </ShapeCard>
            </div>
            </Lift>
          </>,
        )}
      </div>
    </LoadingShapes>
  );
}

/** The inbox: the page title and its controls as grey shapes, then the conversation rows; the right pane stays empty. */
export function MessagesLoading() {
  return (
    <LoadingShapes>
      <div className={messagesStyles.shell} data-screen="list">
        <section className={cx(messagesStyles.pane, messagesStyles.inboxPane)}>
          <div className={messagesStyles.inboxHead}>
            <div className={messagesStyles.filters}>
              <h1 className={messagesStyles.heading}>Messages</h1>
              <Shape kind="pill" w={75} h={44} style={{ marginLeft: 'auto' }} />
              <span className={messagesStyles.bellSlot}>{bell}</span>
            </div>
            <Shape kind="block" w="100%" h={48} />
            <div className={groupStyles.actions}>
              <ButtonShape label="Broadcast" />
              <ButtonShape label="+ New group" />
            </div>
          </div>
          <div className={groupStyles.scroll}>
            <Rows n={6} lead={40} leadKind="round" heights={[65, 65, 65]} inset />
          </div>
        </section>
        <section className={cx(messagesStyles.pane, messagesStyles.threadPane)} />
      </div>
    </LoadingShapes>
  );
}

/** `n` tabs of an underlined tab row. */
const tabs = (widths: number[]) => (
  <div className={styles.tabsRow} style={{ gap: 24, minHeight: 41, paddingTop: 9, overflow: 'hidden' }}>
    {widths.map((w, i) => (
      <Shape key={i} w={w} h={14} />
    ))}
  </div>
);

export function ClientsLoading() {
  return (
    <LoadingShapes>
      <div className={clientsStyles.page}>
        <PageHeader title="Clients" action={<>{bell}{both(<ButtonShape label="+ Invite" size="regular" />, <ButtonShape label="+ Invite client" size="regular" />)}</>} />
        {tabs([70, 88])}
        <Shape kind="block" w="100%" h={48} className={styles.searchShape} />
        <div className={styles.wrap} style={{ flexWrap: 'nowrap', overflow: 'hidden' }}>
          <Shape kind="pill" w={84} h={44} />
          <Shape kind="pill" w={144} h={44} />
        </div>
        <Shape w={120} h={14} />
        <Lift by={[8, 13, 13]}>
          <Rows n={6} lead={40} leadKind="round" heights={[73, 63, 57]} inset head={[3, 3, 37]} />
        </Lift>
      </div>
    </LoadingShapes>
  );
}

export function ProgramsLoading() {
  return (
    <LoadingShapes>
      <div className={programsStyles.page}>
        <PageHeader
          title="Programs"
          subtitle={both(null, <TextShape text={PROGRAMS_SUBTITLE}><Shape w={520} h={10} /></TextShape>)}
          action={<>{bell}{both(phonePill(84), <ButtonShape label="+ New program" size="regular" />)}</>}
        />
        {both(<Shape kind="pill" w="100%" h={54} />, <Shape kind="pill" w={579} h={53} />)}
        <Shape kind="block" w="100%" h={48} className={styles.searchShape} />
        <Lift by={[-4, 3, 2]}>
          <Rows n={5} lead={0} heights={[60, 58, 57]} inset head={[4, 4, 39]} />
        </Lift>
      </div>
    </LoadingShapes>
  );
}

export function PlannerLoading() {
  return (
    <LoadingShapes>
      <div className={plannerStyles.page}>
        <PageHeader
          title="Planner"
          subtitle={
            <TextShape text={PLANNER_SUBTITLE}>
              {both(
                <span className={styles.stack} style={{ gap: 9 }}>
                  <Shape w={260} h={10} />
                  <Shape w={70} h={10} />
                </span>,
                <Shape w={330} h={10} />,
              )}
            </TextShape>
          }
          action={bell}
        />
        <div data-shape-row="first">{both(<Shape kind="pill" w="100%" h={54} />, <Shape kind="pill" w={579} h={53} />)}</div>
        {both(<Shape kind="pill" w="100%" h={54} />, <Shape kind="pill" w={184} h={54} />)}
        <ShapeCard className={cx(styles.detailCard, styles.plannerCard)}>
          <Shape w={180} h={13} />
          <Shape kind="block" w="100%" h={48} />
          <Shape w={90} h={13} />
        </ShapeCard>
      </div>
    </LoadingShapes>
  );
}

export function MealPlansLoading() {
  return (
    <LoadingShapes>
      <div className={cx(nutritionStyles.page, nutritionStyles.plansPage)}>
        <div className={nutritionStyles.inner}>
          <PageHeader title="Nutrition" action={<>{bell}{both(phonePill(84), <ButtonShape label="+ New meal plan" size="regular" />)}</>} />
          {both(<Shape kind="pill" w="100%" h={50} />, <Shape kind="pill" w={274} h={50} />)}
          <Shape w={280} h={10} />
          <Lift by={[12, 10, 10]}>
            <Rows n={5} lead={0} heights={[60, 58, 58]} inset />
          </Lift>
        </div>
      </div>
    </LoadingShapes>
  );
}

/** A meal's pages (view, edit, new) keep the shell they share: Nutrition and its tabs, then the panel. */
export function MealLoading() {
  return (
    <LoadingShapes>
      <MealsShell>
        <ShapeCard className={cx(styles.detailCard, styles.mealCard)} cardMarker>
          <Shape w={90} h={14} />
          <Shape w="55%" h={20} />
          <Shape kind="block" w="100%" h={200} className={styles.mealPhoto} />
          <Shape w="92%" h={13} />
          <Shape w="70%" h={13} />
        </ShapeCard>
      </MealsShell>
    </LoadingShapes>
  );
}
