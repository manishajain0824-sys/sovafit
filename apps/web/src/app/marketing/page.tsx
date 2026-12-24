import { TRIAL_LENGTH } from '@/lib/marketing/trial-copy';
import type { Metadata } from 'next';
import { SiteShell } from '@/components/site/r7/shell';
import s from '@/components/site/r7/r7.module.css';
import { Photo, Screen } from '@/components/site/r7/shot';
import { StepCard } from '@/components/site/r7/step-card';
import { TabSet } from '@/components/site/r7/tab-set';
import { FOOD_ITEMS, FOOD_NOTE, FOOD_SUB, FOOD_TITLE } from '@/components/site/food-copy';
import { loadSite, type SitePageProps, price } from '@/components/site/site';

// The home page, r7 (8 Dec 2026): the loop (assess, find, fix, protect, re-assess) first, then live sessions,
// measured progress, check-ins and the client app, everything else, pricing, FAQ. Mockup and benchmark notes:
// sovafit-ops/mockups/website-r7.
export const metadata: Metadata = {
  title: { absolute: 'Sovafit: coaching software that knows the body doing the workout' },
  description:
    'Coaching software that assesses how your client moves, finds what is tight or weak on each side, and keeps their pains in view in every session.',
};

const STEPS = [
  { key: 'assess', name: 'Assess', say: 'Nine movement tests, in person.' },
  { key: 'find', name: 'Find', say: 'Tight and weak muscles, per side.' },
  { key: 'fix', name: 'Fix', say: 'A suggested corrective workout.' },
  { key: 'protect', name: 'Protect', say: 'Pains follow the client everywhere.' },
  { key: 'reassess', name: 'Re-assess', say: 'Test again and compare.' },
] as const;

/**
 * The hero's pins, in the app's own words (packages/shared/src/assessment): the overhead squat's "Feet turn out"
 * checkpoint, and the muscles its rule suggests, as the body map labels them. x/y: % of the photo. dir: where the label
 * sits from the dot; phone: the same on narrow screens, or "off" to leave the pin out there.
 */
const PINS = [
  { key: 'glute', name: 'Glute medius', value: 'Possibly underactive', x: 77, y: 53, dir: 'l', phone: 'l' },
  { key: 'calves', name: 'Calves', value: 'Possibly overactive', x: 51, y: 74, dir: 'r', phone: 'off' },
  { key: 'feet', name: 'Feet turn out', value: 'Slight · L R', x: 77.5, y: 87, dir: 'l', phone: 'l' },
] as const;

const CLIENTS = [
  // Dana's and Priya's captures exist in Light only: their tabs are hidden in Dark, so Marco (Dark twin) opens first.
  { key: 'dana', name: 'Dana', lightOnly: true },
  { key: 'marco', name: 'Marco', lightOnly: false },
  { key: 'priya', name: 'Priya', lightOnly: true },
] as const;

function StepHead({ n, name }: { n: number; name: string }) {
  return (
    <div className={s.stepHead}>
      <span className={s.stepNum} aria-hidden="true">
        {n}
      </span>
      <h3>{name}</h3>
    </div>
  );
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details>
      <summary>
        {q}
        <span className={s.pm} aria-hidden="true" />
      </summary>
      <p>{children}</p>
    </details>
  );
}

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href, claims } = site;
  return (
    <SiteShell site={site} current="home">
      {/* 1. Hero */}
      <section className={s.hero}>
        <div className={`${s.wrap} ${s.heroGrid}`}>
          <div className={s.heroCopy}>
            <h1 className={s.h1}>Any app can log a workout. Sovafit knows the body doing it.</h1>
            <p className={s.lede}>
              Assess how your client moves, see which muscles are tight or weak on each side, and give them the
              corrective work to fix it. Their pains and injuries stay in view in every session after that.
            </p>
            <div className={s.heroCta}>
              <a className={s.btn} href={href('/signup')}>
                {site.cta}
              </a>
              <small>{site.trialOpen ? 'No card needed' : 'We will email you to set up your account'}</small>
            </div>
          </div>
          {/* "Live body read" (owner, 8 Dec): one coaching photo, the checkpoints the coach rates pinned to the client's
              joints in the app's own words, then the body map those ratings build. Pins sit in % of a 3:2 box that
              always shows the whole photo, so they stay on the joints at every width. */}
          <figure className={s.read}>
            <div className={s.readPhoto}>
              {/* eslint-disable-next-line @next/next/no-img-element -- static WebP, sized; the hero's one large picture */}
              <img
                src="/site/home/coach-squat.webp"
                width={1500}
                height={1000}
                fetchPriority="high"
                alt="A coach kneels beside a client in a wide dumbbell squat and rates her movement on a tablet."
              />
              <ul className={s.pins} aria-label="What the coach rates in this squat">
                {PINS.map((p, i) => (
                  <li
                    key={p.key}
                    className={`${s.pin} ${s[`pin_${p.dir}`]} ${s[`pinPhone_${p.phone}`]}`}
                    style={{ '--x': `${p.x}%`, '--y': `${p.y}%`, '--i': i } as React.CSSProperties}
                  >
                    <span className={s.pinLine} aria-hidden="true" />
                    <span className={s.chip}>
                      <b>{p.name}</b> {p.value}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className={`${s.readCard} ${s.shot}`}>
              <Screen
                name="cw-bodymap-phone"
                size={{ w: 1086, h: 672 }}
                eager
                alt="The body map those ratings build: muscles marked possibly overactive and possibly underactive, front and back, left and right"
              />
            </div>
            <figcaption className={s.vh}>Sample ratings. Sovafit suggests possible contributors; the coach confirms them.</figcaption>
          </figure>
        </div>
      </section>

      {/* Proof slot: a quote from Luis goes here once he gives permission for his quote and photo. */}
      <section className={s.proof} aria-hidden="true" />

      {/* 2. The loop */}
      <section className={s.sec} id="assessment">
        <div className={s.wrap}>
          <div className={s.head}>
            <h2 className={s.h2}>Assess, find, fix, protect, and check again</h2>
            <p className={s.sub}>
              The assessment runs on the coach website, on a tablet or laptop beside your client. Each step feeds the
              next, and the last one takes you back to the first.
            </p>
          </div>
          <TabSet
            label="The five steps"
            className={s.loopSet}
            listClassName={s.stepTabs}
            tabClassName={s.stepTab}
            panelsClassName={s.stage}
            panelClassName={s.stepPanel}
            tabs={STEPS.map((st, i) => ({
              key: st.key,
              label: (
                <>
                  <span className={s.stepNum}>{i + 1}</span>
                  <b>{st.name}</b>
                  <span>{st.say}</span>
                </>
              ),
            }))}
          >
            <StepCard n={1} name={STEPS[0].name} say={STEPS[0].say}>
              <div className={s.stepCopy}>
                <StepHead n={1} name="Assess" />
                <p className={s.say}>Nine movement tests, done in person.</p>
                <p className={s.body}>
                  Front view, then side. For each checkpoint, such as heels lift or knees cave in, tap Normal, Slight or
                  Severe for the left and right side. The movement score comes from what you see.
                </p>
                <ul className={s.tests} aria-label="The nine tests">
                  <li>Overhead squat</li>
                  <li>Single-leg squat</li>
                  <li>Push-up</li>
                  <li>Shoulder mobility</li>
                  <li>Straight-leg raise</li>
                  <li>Posture</li>
                  <li>Side-lying hip hold</li>
                  <li>Wall shoulder flexion</li>
                  <li>Seated hip internal rotation</li>
                </ul>
              </div>
              <figure className={s.stepVis}>
                <div className={`${s.well} ${s.wScore}`}>
                  <Screen
                    className={s.shot}
                    name="cw-score"
                    size={{ w: 1086, h: 817 }}
                    phone={{ w: 1086, h: 387 }}
                    alt="Movement score 87 out of 100 for the overhead squat, and what to work on first: calves, shins, adductors, TFL and hamstrings, left and right"
                  />
                </div>
                <figcaption className={s.cap}>Dana&apos;s movement score after the overhead squat.</figcaption>
              </figure>
            </StepCard>
            <StepCard n={2} name={STEPS[1].name} say={STEPS[1].say}>
              <div className={s.stepCopy}>
                <StepHead n={2} name="Find" />
                <p className={s.say}>Tight and weak muscles, per side, on one body map.</p>
                <p className={s.body}>
                  Each finding suggests the muscles likely behind it. You confirm each one, left and right, and only
                  what you confirm goes on the map.
                </p>
                <ul className={s.points}>
                  <li>
                    <b>Two colours,</b> overactive and underactive, front and back.
                  </li>
                  <li>
                    <b>Left and right</b> confirmed on their own, so one-sided problems show.
                  </li>
                  <li>
                    <b>The same picture</b> for you and your client.
                  </li>
                </ul>
              </div>
              <figure className={s.stepVis}>
                <div className={`${s.well} ${s.wFind}`}>
                  <Screen
                    className={s.shot}
                    name="cw-findings-phone"
                    size={{ w: 917, h: 952 }}
                    alt="Findings: calves, adductors, TFL and hamstrings each confirmed on the left and the right"
                  />
                </div>
                <figcaption className={s.cap}>Possible contributors the coach confirmed, not a diagnosis.</figcaption>
              </figure>
            </StepCard>
            <StepCard n={3} name={STEPS[2].name} say={STEPS[2].say}>
              <div className={s.stepCopy}>
                <StepHead n={3} name="Fix" />
                <p className={s.say}>A suggested corrective workout from your library.</p>
                <p className={s.body}>
                  The workout is suggested from the muscles you confirmed: release and stretch first, then strengthen. Tap
                  Swap to see the other exercises for a muscle and the evidence for each. Tap Choose a day for Dana and
                  Sovafit builds Corrective – Dana with sets and rest filled in.
                </p>
                <ul className={s.points}>
                  <li>
                    <b>Yours first.</b> Exercises you have tagged to a muscle are offered before the built-in ones.
                  </li>
                  <li>
                    <b>Nothing is sent</b> until you change what you want and assign it to her app.
                  </li>
                </ul>
              </div>
              <figure className={s.stepVis}>
                <div className={`${s.well} ${s.wFix}`}>
                  <Screen
                    className={s.shot}
                    name="cw-correctives"
                    size={{ w: 1400, h: 741 }}
                    phone={{ w: 720, h: 784 }}
                    alt="Corrective exercises for shins and glute medius, each with sets, reps and evidence, one picked for each muscle"
                  />
                </div>
                <figcaption className={s.cap}>Picking correctives for each confirmed muscle.</figcaption>
              </figure>
            </StepCard>
            <StepCard n={4} name={STEPS[3].name} say={STEPS[3].say}>
              <div className={s.stepCopy}>
                <StepHead n={4} name="Protect" />
                <p className={s.say}>Pains and injuries follow the client everywhere.</p>
                <p className={s.body}>Pains, injuries and limitations go on a body map that you and your client both see.</p>
                <ul className={s.points}>
                  <li>
                    <b>Check-ins:</b> clients pin where it hurts, and it lands on this map.
                  </li>
                  <li>
                    <b>Workout builder:</b> the flags sit above every workout you build for them.
                  </li>
                  <li>
                    <b>Session logger:</b> they stay in view while you log a set.
                  </li>
                  <li>
                    <b>Client&apos;s app:</b> Dana sees her own flags too.
                  </li>
                </ul>
              </div>
              <figure className={s.stepVis}>
                <div className={`${s.well} ${s.wFlags}`}>
                  <Screen
                    className={s.shot}
                    name="cw-flags"
                    size={{ w: 873, h: 1374 }}
                    alt="Limitations and injuries for Dana: left knee pain and right shoulder pain since 30 November, pinned on a front and back body map"
                  />
                </div>
                <figcaption className={s.cap}>Dana&apos;s flags: left knee, right shoulder.</figcaption>
              </figure>
            </StepCard>
            <StepCard n={5} name={STEPS[4].name} say={STEPS[4].say}>
              <div className={s.stepCopy}>
                <StepHead n={5} name="Re-assess" />
                <p className={s.say}>Run the tests again and compare.</p>
                <p className={s.body}>
                  Retests are planned in a cycle. When one is due, repeat the assessment, and Compare to last time shows
                  what changed on each side.
                </p>
                <p className={s.back}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12a8 8 0 1 0 2.4-5.7" />
                    <path d="M4 3.5V8h4.5" />
                  </svg>
                  Then back to step&nbsp;1.
                </p>
              </div>
              <figure className={s.stepVis}>
                <div className={`${s.well} ${s.wCycle}`}>
                  <Screen
                    className={s.shot}
                    name="cw-cycle"
                    size={{ w: 1351, h: 438 }}
                    phone={{ w: 838, h: 325 }}
                    alt="Dana's assessment cycle: Initial done on 30 November with score 87, Retest 1 due 28 December with a Start button, Retest 2 optional"
                  />
                </div>
                <figcaption className={s.cap}>Dana&apos;s cycle: Retest 1 is due on 28 Dec.</figcaption>
              </figure>
            </StepCard>
          </TabSet>
        </div>
      </section>

      {/* 3. Live sessions */}
      <section className={s.sec} id="sessions">
        <div className={`${s.wrap} ${s.split}`}>
          <div className={s.liveCopy}>
            <div className={s.head}>
              <h2 className={s.h2}>Coach several clients in one session</h2>
              <p className={s.sub}>Run group or semi-private sessions in person. Each person keeps their own workout.</p>
            </div>
            <ul className={s.points}>
              <li>
                <b>Several clients at once.</b> Start one session for a single client or a small group. Marco can run an
                upper-body superset while Dana and Priya work through Full Body A.
              </li>
              <li>
                <b>Switch in one tap.</b> Tap a name and you land on that client&apos;s current exercise and set, not the
                top of the workout.
              </li>
              <li>
                <b>Log for them, or hand it back.</b> Log sets for a client yourself, then hand logging back to their own
                phone. Both end up in the same workout history.
              </li>
            </ul>
          </div>
          <TabSet
            label="Clients in this session"
            className={s.liveSet}
            listClassName={s.clientTabs}
            tabClassName={s.clientTab}
            panelsClassName={s.liveStage}
            panelClassName={s.livePanel}
            tabs={CLIENTS.map((c) => ({ key: c.key, label: c.name, lightOnly: c.lightOnly }))}
            initial={1}
            stage={
              <Photo
                name="group-class"
                size={{ w: 1200, h: 1200 }}
                alt="A small group trains together with dumbbells in a bright studio"
                className={s.livePhoto}
              />
            }
          >
            <>
              <p className={s.note}>
                <b>Dana is on Full Body A.</b> Four sets ticked, and the next exercise is one tap away.
              </p>
              <Screen
                className={`${s.livePhone} ${s.phone}`}
                name="ph-dana-logger"
                size={{ w: 640, h: 1319 }}
                themed={false}
                alt="Dana's Full Body A in the Sovafit app, four sets of dumbbell bench press ticked"
              />
            </>
            <>
              <p className={s.note}>
                <b>Marco is on Superset A.</b> He ticks each exercise on his phone, and the finished round folds away.
              </p>
              <Screen
                className={`${s.livePhone} ${s.phone}`}
                name="ph-marco-superset"
                size={{ w: 640, h: 1326 }}
                alt="Marco's Upper Superset in the Sovafit app, round 1 finished and folded away, round 2 of 3 open"
              />
            </>
            <>
              <p className={s.note}>
                <b>Priya is done.</b> She gets a summary of the session and a sticker for finishing.
              </p>
              <Screen
                className={`${s.livePhone} ${s.phone}`}
                name="ph-priya-summary"
                size={{ w: 640, h: 1319 }}
                themed={false}
                alt="Priya's workout summary in the Sovafit app: Full Body A done, progress and a new sticker"
              />
            </>
          </TabSet>
        </div>
      </section>

      {/* 4. Measured progress */}
      <section className={s.sec} id="progress">
        <div className={`${s.wrap} ${s.split} ${s.flip}`}>
          <div className={s.measureVis}>
            <Screen
              className={`${s.shot} ${s.mStrength}`}
              name="cw-strength"
              size={{ w: 1512, h: 528 }}
              alt="Strength table for Dana: barbell deadlift, bench press and squat with last session and trend"
            />
            <Screen
              className={s.shot}
              name="cw-weight"
              size={{ w: 725, h: 247 }}
              alt="Weight card: 178.5 lb, down 1.5 lb over a year, logged by Dana"
            />
            <p className={s.cap}>From Dana&apos;s Metrics tab on the coach website.</p>
          </div>
          <div className={s.measureCopy}>
            <div className={s.head}>
              <h2 className={s.h2}>Progress you can measure</h2>
              <p className={s.sub}>Numbers that belong to the client, saved in one place.</p>
            </div>
            <ul className={s.metrics}>
              <li>
                <b>InBody scans</b>
                <span>Add scan results and follow body composition over time.</span>
              </li>
              <li>
                <b>Body-fat calculator</b>
                <span>Work it out in the session and save it to the client.</span>
              </li>
              <li>
                <b>
                  VO<sub>2</sub> max calculator
                </b>
                <span>Run the test, and the estimate is saved to the client.</span>
              </li>
              <li>
                <b>Apple Health</b>
                <span>With the client&apos;s permission, readings come in.</span>
              </li>
              <li className={s.wide}>
                <b>Lifts</b>
                <span>Heaviest set and last session, exercise by exercise.</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 4b. Food */}
      <section className={s.sec} id="food" aria-labelledby="food-h">
        <div className={s.wrap}>
          <div className={s.head}>
            <h2 className={s.h2} id="food-h">
              {FOOD_TITLE}
            </h2>
            <p className={s.sub}>{FOOD_SUB}</p>
          </div>
          <ul className={s.metrics}>
            {FOOD_ITEMS.map((it) => (
              <li key={it.name}>
                <b>{it.name}</b>
                <span>{it.line}</span>
              </li>
            ))}
          </ul>
          <p className={s.cap}>{FOOD_NOTE}</p>
        </div>
      </section>

      {/* 5. Check-ins and the client app */}
      <section className={s.sec} id="checkins">
        <div className={s.wrap}>
          <div className={s.split}>
            <div className={s.checkCopy}>
              <div className={s.head}>
                <h2 className={s.h2}>Questionnaires and check-ins, in the app</h2>
                <p className={s.sub}>
                  Gather key client information, create your own check-ins, and send them whenever you need.
                </p>
              </div>
              <ul className={s.points}>
                <li>
                  <b>Ready-made intake.</b> 33 questions on goals, training, sleep, stress, food and health. Edit any of
                  them.
                </li>
                <li>
                  <b>Flagged for you.</b> A yes to pain, medication or a medical condition gets a follow-up question.
                </li>
                <li>
                  <b>Your own check-ins.</b> Chips, 0–10 scales, sliders, yes or no, and text. Clients get a push and a
                  tile on Today.
                </li>
              </ul>
            </div>
            <figure>
              <Screen
                className={s.shot}
                name="cw-intake"
                size={{ w: 1226, h: 822 }}
                phone={{ w: 873, h: 621 }}
                alt="The ready-made Initial client interview: 33 questions in four sections, Goals and Motivation, Exercise History, Barriers and Health and Lifestyle"
              />
              <figcaption className={s.cap}>The ready-made intake: 33 questions in four sections.</figcaption>
            </figure>
          </div>
          <div className={`${s.split} ${s.flip} ${s.appRow}`}>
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
            <div className={s.appCopy}>
              <h2 className={s.h2}>Your clients get their own app</h2>
              <p className={s.sub}>
                Free for your clients on iPhone (Android coming soon). Their week of workouts, what they did last time, and a summary after
                every session.
              </p>
              <ul className={s.points}>
                <li>
                  <b>Today</b> shows their workout, streak and newest sticker.
                </li>
                <li>
                  <b>The week ahead,</b> with what is coming up next.
                </li>
                <li>
                  <b>Last time</b> beside every exercise, so they know what to beat.
                </li>
                <li>
                  <b>Check-ins and flags</b> they can answer and see.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Also in Sovafit */}
      <section className={s.sec} id="features">
        <div className={s.wrap}>
          <div className={s.head}>
            <h2 className={s.h2}>Also in Sovafit</h2>
            <p className={s.sub}>The everyday tools for running your coaching.</p>
          </div>
          <div className={s.bento}>
            <div className={`${s.tile} ${s.tBuilder}`}>
              <h3>Workout builder</h3>
              <p>Build a session the way you coach it.</p>
              <ul>
                <li>Sections and supersets</li>
                <li>Load, reps, time and rest per set</li>
                <li>Drop sets and each-side work</li>
                <li>Save to your library and reuse</li>
              </ul>
            </div>
            <div className={`${s.tile} ${s.t4}`}>
              <h3>Programs</h3>
              <p>Week by week. Edits reach clients already on it.</p>
            </div>
            <div className={`${s.tile} ${s.t3}`}>
              <h3>Logging</h3>
              <p>Sets ticked on the client&apos;s phone or yours. Log without signal: it syncs later.</p>
            </div>
            <div className={`${s.tile} ${s.t3}`}>
              <h3>Messages</h3>
              <p>One-to-one chat with each client.</p>
            </div>
            <div className={`${s.tile} ${s.t4}`}>
              <h3>Community</h3>
              <p>A private feed where your clients share wins.</p>
            </div>
            <div className={`${s.tile} ${s.t4}`}>
              <h3>Meals</h3>
              <p>Clients log meals against the targets you set.</p>
            </div>
            <div className={`${s.tile} ${s.t3}`}>
              <h3>Swaps</h3>
              <p>Clients swap a session, if you allow it.</p>
            </div>
            <div className={`${s.tile} ${s.tStickers}`}>
              <div>
                <h3>Stickers</h3>
                <p>Collected for finished workouts, from the Golden Gate to the Taj Mahal.</p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- a small static sticker, sized in the markup */}
              <img src="/site/home/sticker-golden-gate.webp" width={88} height={88} loading="lazy" alt="Golden Gate Bridge sticker" />
            </div>
          </div>
          <div className={s.alsoFoot}>
            <a className={s.link} href={href('/features')}>
              See every feature
            </a>
          </div>
        </div>
      </section>

      {/* 7. Pricing */}
      <section className={s.sec} id="pricing">
        <div className={s.wrap}>
          <div className={s.headRow}>
            <div className={s.head}>
              <h2 className={s.h2}>Pay for the clients you coach</h2>
              <p className={s.sub}>
                {site.trialOpen ? `Free for ${TRIAL_LENGTH} with up to 15 clients. After that, stay free with up to 5.` : 'Free for up to 5 clients. Request access and we will email you to set up your account.'}
              </p>
            </div>
            <a className={s.link} href={href('/pricing')}>
              See all plans
            </a>
          </div>
          <div className={s.plans}>
            <div className={s.plan}>
              <span className={s.planName}>Free</span>
              <span className={s.who}>Up to 5 clients</span>
              <span className={s.price}>
                <span data-p="free.m">{price(region, 'free.m')}</span>
                <small>always</small>
              </span>
              <a className={`${s.btn} ${s.quiet}`} href={href('/signup')}>
                {site.cta}
              </a>
            </div>
            <div className={s.plan}>
              <span className={s.planName}>Solo</span>
              <span className={s.who}>Up to 15 clients</span>
              <span className={s.price}>
                <span data-p="solo.m">{price(region, 'solo.m')}</span>
                <small>a month</small>
              </span>
              <a className={`${s.btn} ${s.quiet}`} href={href('/pricing')}>
                See Solo
              </a>
            </div>
            <div className={`${s.plan} ${s.rec}`}>
              <span className={s.planName}>
                Pro <span className={s.badge}>Recommended</span>
              </span>
              <span className={s.who}>Up to 30 clients</span>
              <span className={s.price}>
                <span data-p="pro.m">{price(region, 'pro.m')}</span>
                <small>a month</small>
              </span>
              <a className={s.btn} href={href('/pricing')}>
                See Pro
              </a>
            </div>
            <div className={s.plan}>
              <span className={s.planName}>Studio</span>
              <span className={s.who}>Up to 50 clients</span>
              <span className={s.price}>
                <span data-p="studio.m">{price(region, 'studio.m')}</span>
                <small>a month</small>
              </span>
              <a className={`${s.btn} ${s.quiet}`} href={href('/pricing')}>
                See Studio
              </a>
            </div>
          </div>
          <p className={s.priceNote}>Your clients never pay for the app.</p>
        </div>
      </section>

      {/* 8. FAQ */}
      <section className={s.sec} id="faq">
        <div className={`${s.wrap} ${s.faqGrid}`}>
          <div className={s.faqHead}>
            <h2 className={s.h2}>Questions coaches ask first</h2>
            <p>
              Something else?{' '}
              <a className={s.link} href={href('/contact')}>
                Send us a message
              </a>
            </p>
          </div>
          <div className={s.faqList}>
            <Faq q="Which phones does the client app run on?">
              iPhone today, Android coming soon. You plan and run assessments on the coach website, in any browser on a computer or tablet.
            </Faq>
            <Faq q="Can I use my own corrective exercises?">
              Yes. Tag your own exercises to a muscle and they are offered first, marked Yours, before the built-in
              suggestions.
            </Faq>
            <Faq q="Are some features only on bigger plans?">
              No. Coach plans differ only by how many active clients you coach.
            </Faq>
            {site.trialOpen ? (
            <Faq q="What happens when the trial ends?">
              You move to the Free plan for up to 5 clients unless you choose a paid plan. Nothing is deleted.
            </Faq>
            ) : null}
            <Faq q="Can I change or cancel any time?">
              {claims.checkoutLive
                ? 'Yes. Upgrades start right away. Downgrades and cancellations take effect at the end of the period you’ve paid for.'
                : (site.trialOpen ? 'Yes. Paid plans aren’t open yet, so there is nothing to cancel: the trial and the Free plan need no card.' : 'Yes. Paid plans aren’t open yet, so there is nothing to cancel.')}
            </Faq>
          </div>
        </div>
      </section>

      {/* 9. Final call to action */}
      <section className={s.sec}>
        <div className={s.wrap}>
          <div className={s.cta}>
            <Photo
              name="coach-pushup"
              size={{ w: 1200, h: 800 }}
              alt="A coach kneels beside a client and watches her push-up form"
              className={s.ctaPhoto}
            />
            <div className={s.ctaCopy}>
              <h2 className={s.h2}>Try it with your next client</h2>
              <p className={s.sub}>Run an assessment and send their first corrective workout today.</p>
              <a className={s.btn} href={href('/signup')}>
                {site.cta}
              </a>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
