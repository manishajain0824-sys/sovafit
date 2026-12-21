import { TRIAL_LENGTH } from '@/lib/marketing/trial-copy';
import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { JumpBar } from '@/components/site/r7/jump-bar';
import { Screen } from '@/components/site/r7/shot';
import { FOOD_ITEMS, FOOD_NOTE, FOOD_SUB, FOOD_TITLE } from '@/components/site/food-copy';
import { loadSite, type SitePageProps } from '@/components/site/site';

// Features (r7). One job: a coach comparing tools checks "does it do X?". A reference page, grouped, scannable; the
// home page tells the story. The nine tests and what each looks at come from packages/shared/src/assessment/library.ts.
export const metadata: Metadata = {
  title: { absolute: 'Sovafit features' },
  description:
    'Everything Sovafit gives you and your clients: movement assessment, workout builder, programs, live sessions, injuries and limitations, progress, messages and the client app.',
};

type Item = { name: string; line: string };

const TESTS: Item[] = [
  { name: 'Overhead squat', line: 'Feet, knees and hips from the front; trunk, shoulders and head from the side.' },
  { name: 'Single-leg squat', line: 'Each leg: knee caving in, the opposite hip dropping, the trunk leaning.' },
  { name: 'Push-up', line: 'From the side: hips sagging or piking, shoulders, head. You note the type done.' },
  { name: 'Shoulder mobility', line: 'The reach gap for the top hand, each side, in cm, and any shoulder hike.' },
  { name: 'Straight-leg raise', line: 'How high each straight leg lifts, in degrees.' },
  { name: 'Posture', line: 'A side-view checklist, recorded only.' },
  { name: 'Side-lying hip hold', line: 'Hold time for each top leg, and what the hips and toes do.' },
  { name: 'Wall shoulder flexion', line: 'Thumb-to-wall gap each side, and whether the low back leaves the wall.' },
  { name: 'Seated hip internal rotation', line: 'How far each hip turns in, in degrees.' },
];

const GROUPS: {
  id: string;
  nav: string;
  title: string;
  sub: string;
  items: Item[];
  shot: React.ReactNode;
  /** One column beside a tall phone screen, so the list and the picture end together. */
  oneCol?: boolean;
}[] = [
  {
    id: 'plan',
    nav: 'Plan',
    title: 'Plan the training',
    sub: 'On the coach website, in the browser on any computer.',
    shot: (
      <Screen
        className={s.shot}
        name="cw-builder"
        size={{ w: 1160, h: 730 }}
        phone={{ w: 460, h: 400 }}
        alt="The workout builder: an Upper Body workout, a warm-up and a main section, a barbell squat in a superset with a dumbbell curl, and the sets for a bodyweight squat"
      />
    ),
    items: [
      { name: 'Workout builder', line: 'Build from your exercise library, with notes on any exercise.' },
      { name: 'Sections', line: 'Warm-up, main and your own, in any order.' },
      { name: 'Supersets', line: 'Group exercises, each superset with its own rest.' },
      { name: 'Every set', line: 'Reps, load, time, tempo and rest, each side if you need it.' },
      { name: 'Drop sets', line: 'Added to any set.' },
      { name: 'Library', line: 'Save workouts and reuse them in programs.' },
      { name: 'Programs', line: 'Lay workouts out week by week and assign a program to a client.' },
      { name: 'Live edits', line: 'Changes reach clients already on the program.' },
    ],
  },
  {
    id: 'sessions',
    nav: 'Run sessions',
    title: 'Run sessions in person',
    sub: 'One client or a small group, each person on their own workout.',
    oneCol: true,
    shot: (
      <Screen
        className={`${s.phone} ${s.phoneShot}`}
        name="ph-logging"
        size={{ w: 640, h: 918 }}
        alt="A workout in progress in the Sovafit app: Superset A, round 1 of 3, three sets of 44 lb for 10 reps, with Drop set and Add set"
      />
    ),
    items: [
      { name: 'Several clients at once', line: 'Start one session for a single client or a small group.' },
      { name: 'Switch in one tap', line: 'You land on that client’s current exercise and set.' },
      { name: 'Log for them', line: 'Log sets for a client yourself, then hand logging back to their phone.' },
      { name: 'One history', line: 'What you log and what they log end up in the same workout history.' },
      { name: 'Last time', line: 'Last session’s numbers beside every exercise.' },
      { name: 'Drop sets and extra sets', line: 'Added on the spot while you train.' },
    ],
  },
  {
    id: 'track',
    nav: 'Track',
    title: 'Track every client',
    sub: 'Who is training, who has slipped, and what is changing.',
    shot: (
      <Screen
        className={s.shot}
        name="cw-clients"
        size={{ w: 1160, h: 490 }}
        phone={{ w: 660, h: 238 }}
        alt="The client list: two clients on track, one with 2 missed sessions, with last workout, four-week progress and plan"
      />
    ),
    items: [
      { name: 'Client list', line: 'Who trained today, who missed a session this week, who has nothing planned.' },
      { name: 'At a glance', line: 'Last session and weekly progress, with search and filters. Invited and paused clients too.' },
      { name: 'InBody scans', line: 'Add scan results and follow body composition over time.' },
      { name: 'Body-fat and VO₂ max calculators', line: 'Work them out in the session and save them to the client.' },
      { name: 'Apple Health', line: 'With the client’s permission, readings come in.' },
      { name: 'Lifts', line: 'Heaviest set and last session, exercise by exercise.' },
    ],
  },
  {
    id: 'talk',
    nav: 'Talk',
    title: 'Talk to your clients',
    sub: 'Everything in one place, next to their training.',
    shot: (
      <Screen
        className={`${s.shot} ${s.chatShot}`}
        name="ph-chat"
        size={{ w: 640, h: 403 }}
        alt="Messages between a coach and a client in the Sovafit app: Nice work on Tuesday! Keep the bench at 44 lb today. Will do, thanks!"
      />
    ),
    items: [
      { name: 'Messages', line: 'One thread with each client, with photos.' },
      { name: 'Community', line: 'A private group only your clients see, where they share wins and you pin updates.' },
      { name: 'Ready-made intake', line: '33 questions on goals, training, sleep, stress, food and health. Edit any of them.' },
      { name: 'Flagged answers', line: 'A yes to pain, medication or a medical condition gets a follow-up question.' },
      { name: 'Your own check-ins', line: 'Chips, 0–10 scales, sliders, yes or no, and text.' },
      { name: 'Sent to the app', line: 'Clients get a push and a tile on Today.' },
    ],
  },
];

const APP: Item[] = [
  { name: 'Today', line: 'Today’s workout on the first screen, with their weekly streak and newest sticker.' },
  { name: 'The week', line: 'This week’s days and what is coming up next.' },
  { name: 'Log a workout', line: 'Weight and reps for every set, with last time’s numbers as a guide.' },
  { name: 'Log without signal', line: 'Workouts sync when they are back online.' },
  { name: 'Swap a session', line: 'If you turn it on, they do a past workout or build their own, and you see what they did.' },
  { name: 'Stickers', line: 'Collected for finished workouts: animals, landmarks and more.' },
  { name: 'Meals', line: 'Logged against the targets you set.' },
  { name: 'Flags and check-ins', line: 'They see their own flags and answer your check-ins.' },
];

function List({ items, label, oneCol }: { items: Item[]; label?: string; oneCol?: boolean | undefined }) {
  return (
    <ul className={oneCol ? `${s.featList} ${s.oneCol}` : s.featList} aria-label={label}>
      {items.map((it) => (
        <li key={it.name}>
          <b>{it.name}</b>
          <span>{it.line}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  const jumps = [{ id: 'assess', nav: 'Assess' }, ...GROUPS.map((g) => ({ id: g.id, nav: g.nav })), { id: 'food', nav: 'Food' }, { id: 'client-app', nav: 'Client app' }];
  return (
    <SiteShell site={site} current="features">
      <section className={s.pageHead}>
        <div className={s.wrap}>
          <h1 className={s.h1}>What you and your clients get</h1>
          <p className={s.lede}>
            A website for you and a free iPhone app for your clients (Android coming soon). Coach plans differ only by how many active clients
            you coach.
          </p>
        </div>
      </section>

      <JumpBar items={jumps} className={s.jump} innerClassName={`${s.wrap} ${s.jumpIn}`} />

      <section className={s.group} id="assess" aria-labelledby="assess-h">
        <div className={s.wrap}>
          <div className={s.groupHead}>
            <h2 className={s.h2} id="assess-h">
              Assess how they move
            </h2>
            <p className={s.sub}>On the coach website, on a tablet or laptop beside your client.</p>
          </div>
          <div className={s.groupGrid}>
            <figure className={s.groupVis}>
              <Screen
                className={s.shot}
                name="cw-bodymap"
                size={{ w: 1086, h: 1017 }}
                phone={{ w: 1086, h: 672 }}
                alt="Muscles confirmed by the coach on a front and back body map: possibly overactive and underactive, with TFL, adductors and hamstrings listed"
              />
              <figcaption className={s.cap}>A body map after the first assessment. Sample data.</figcaption>
            </figure>
            <div>
              <h3 className={s.listHead}>Nine movement tests</h3>
              <p className={s.listSub}>
                For each checkpoint you tap Normal, Slight or Severe, left and right. The movement score comes from what
                you see.
              </p>
              <div className={s.testsWide}>
                <List items={TESTS} label="The nine tests" />
              </div>
              <div className={s.testsPhone}>
                <ul className={s.testNames} aria-label="The nine tests">
                  {TESTS.map((t) => (
                    <li key={t.name}>{t.name}</li>
                  ))}
                </ul>
                <details className={s.more}>
                  <summary>See what each test looks at</summary>
                  <List items={TESTS} />
                </details>
              </div>
              <h3 className={s.listHead}>After the tests</h3>
              <List
                items={[
                  { name: 'Findings, per side', line: 'Each finding suggests the muscles likely behind it. You confirm left and right.' },
                  { name: 'Body map', line: 'Overactive and underactive, front and back, the same picture for you and your client.' },
                  { name: 'Corrective library', line: 'Grouped by muscle, with the evidence for each. Yours are offered first.' },
                  { name: 'Suggested workout', line: 'Built with sets and rest filled in. Nothing is sent until you assign it.' },
                  { name: 'Pains and injuries', line: 'On a body map with since when, on either side. Clients can add their own.' },
                  { name: 'Flags everywhere', line: 'Above every workout you build for them and while you log a session.' },
                  { name: 'Resolve when healed', line: 'Close a flag once it heals.' },
                  { name: 'What clients see', line: 'Their flags in the app, not your private notes.' },
                  { name: 'Retests', line: 'Planned in a cycle. Compare to last time shows what changed on each side.' },
                ]}
              />
              <p className={s.disc}>Sovafit helps you keep track. It doesn’t diagnose or replace medical advice.</p>
            </div>
          </div>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} className={s.group} id={g.id} aria-labelledby={`${g.id}-h`}>
          <div className={s.wrap}>
            <div className={s.groupHead}>
              <h2 className={s.h2} id={`${g.id}-h`}>
                {g.title}
              </h2>
              <p className={s.sub}>{g.sub}</p>
            </div>
            <div className={s.groupGrid}>
              <figure className={s.groupVis}>{g.shot}</figure>
              <List items={g.items} oneCol={g.oneCol} />
            </div>
          </div>
        </section>
      ))}

      <section className={s.group} id="food" aria-labelledby="food-h">
        <div className={s.wrap}>
          <div className={s.groupHead}>
            <h2 className={s.h2} id="food-h">
              {FOOD_TITLE}
            </h2>
            <p className={s.sub}>{FOOD_SUB}</p>
          </div>
          <List items={FOOD_ITEMS} />
          <p className={s.cap}>{FOOD_NOTE}</p>
        </div>
      </section>

      <section className={s.group} id="client-app" aria-labelledby="client-app-h">
        <div className={s.wrap}>
          <div className={s.groupHead}>
            <h2 className={s.h2} id="client-app-h">
              Your clients&apos; app
            </h2>
            <p className={s.sub}>What your clients carry into the gym.</p>
          </div>
          <div className={s.groupGrid}>
            <div className={s.phones}>
              <figure>
                <Screen
                  className={s.phone}
                  name="ph-today"
                  size={{ w: 640, h: 1326 }}
                  alt="Dana's Today screen: today's Upper Superset with a Start workout button, her streak and newest sticker"
                />
              </figure>
              <figure>
                <Screen
                  className={s.phone}
                  name="ph-week"
                  size={{ w: 640, h: 1326 }}
                  alt="Dana's Workouts tab: this week's days, today's Upper Superset and Full Body A coming up on Wednesday"
                />
              </figure>
            </div>
            <List items={APP} />
          </div>
        </div>
      </section>

      <section className={s.sec}>
        <div className={s.wrap}>
          <div className={s.ctaBand}>
            <div>
              <h2 className={s.h2}>Try it with your next client</h2>
              <p className={s.sub}>
                {site.trialOpen ? `Free for ${TRIAL_LENGTH} with up to 15 clients. No card needed.` : 'Tell us about your coaching and we will email you to set up your account.'}
              </p>
            </div>
            <a className={s.btn} href={href('/signup')}>
              {site.cta}
            </a>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
