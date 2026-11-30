import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';
import {
  ScreenIndex4,
  ScreenFeatures1,
  ScreenFeatures2,
  ScreenIndex5,
  ScreenFeatures3,
  ScreenFeatures4,
  ScreenFeatures5,
} from '@/components/site/screens';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit features' },
  description:
    'Everything Sovafit gives you and your clients: workout builder, programs, injuries and limitations, messages, community, progress and the client app.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href } = site;
  return (
    <SiteShell site={site} current="features">
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>What you and your clients get</h1>
          <p className={cx('lede')}>
            A website for you and a free iPhone app for your clients. Coach
            plans differ only by how many active clients you coach.
          </p>
          <div className={cx('cta')}>
            <a className={cx('btn')} href={href('/signup')}>
              Start 30-day free trial
            </a>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('subh')}>
            <h2 className={cx('h2')}>Coach website</h2>
            <p className={cx('sub')}>
              Where you plan the training and keep an eye on every client. It
              runs in the browser on any computer.
            </p>
          </div>
          <div className={cx('frows')}>
            <div className={cx('frow')}>
              <div className={cx('t')}>
                <h3 className={cx('h3')}>Workout builder</h3>
                <p>
                  Build a workout from your exercise library. Group exercises
                  into supersets, split the session into sections such as
                  warm-up and main, and set reps, load, tempo and rest for each
                  set.
                </p>
                <ul className={cx('ticks')}>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Warm-up, main and other sections
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Supersets with their own rest
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Reps, load, tempo and rest per set
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Reorder exercises and sections
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Reuse exercises from your library
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Save workouts to use in programs
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Notes on any exercise
                  </li>
                </ul>
              </div>
              <div className={cx('vis')}>
                <ScreenIndex4 region={region} />
              </div>
            </div>
            <div className={cx('frow flip')}>
              <div className={cx('t')}>
                <h3 className={cx('h3')}>Client list</h3>
                <p>
                  See everyone you coach on one screen: who trained today, who
                  missed a session this week, whose plan is about to end, and
                  who has nothing planned.
                </p>
                <ul className={cx('ticks')}>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Who trained today
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Who missed a session this week
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Who has nothing planned
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Invite new clients by email
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Last session and weekly progress
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Search and filter your list
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Invited and paused clients
                  </li>
                  <li>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Open any client in one click
                  </li>
                </ul>
              </div>
              <div className={cx('vis')}>
                <ScreenFeatures1 />
              </div>
            </div>
            <div className={cx('frow')}>
              <div className={cx('t')}>
                <h3 className={cx('h3')}>Injuries and limitations</h3>
                <p>
                  Keep track of what hurts on a body map, with since when and
                  a note for yourself. Clients can add their own from the app.
                </p>
                <ul className={cx('ticks')}>
                  {[
                    'Pain, injury or limitation, on either side',
                    'A reminder at the top of their workout in the builder',
                    'Shown while you log a session with them',
                    'What clients add appears on your Home',
                    'Clients see their flags in the app, not your private notes',
                    'Resolve a flag once it heals',
                  ].map((tick) => (
                    <li key={tick}>
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      {tick}
                    </li>
                  ))}
                </ul>
                <p className={cx('disc')}>
                  Sovafit helps you keep track. It doesn’t diagnose or replace
                  medical advice.
                </p>
              </div>
              <div className={cx('vis')}>
                <ScreenFeatures5 />
              </div>
            </div>
          </div>
          <ul className={cx('also')}>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                  <path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" />
                </svg>
              </span>
              <p>
                <b>Programs</b>Lay workouts out week by week and assign a
                program to a client.
              </p>
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 5.5h16a1.5 1.5 0 011.5 1.5v9a1.5 1.5 0 01-1.5 1.5H10l-4.5 3.5V17.5H4A1.5 1.5 0 012.5 16V7A1.5 1.5 0 014 5.5z" />
                </svg>
              </span>
              <p>
                <b>Messages</b>Talk to each client in one thread, next to their
                training.
              </p>
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="7.5" r="3" />
                  <circle cx="5" cy="10" r="2.2" />
                  <circle cx="19" cy="10" r="2.2" />
                  <path d="M6.5 20c.5-3.4 2.6-5.3 5.5-5.3s5 1.9 5.5 5.3M1.8 18.5c.3-2 1.4-3.3 3.2-3.6M22.2 18.5c-.3-2-1.4-3.3-3.2-3.6" />
                </svg>
              </span>
              <p>
                <b>Community</b>A private group for your clients, where you can
                post and pin updates.
              </p>
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3.5 3.5v17h17" />
                  <path d="M7.5 15l4-4.5 3 2.5 5-6" />
                </svg>
              </span>
              <p>
                <b>InBody and progress</b>Body measurements and strength numbers
                over time.
              </p>
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="5" y="4" width="14" height="17" rx="2" />
                  <path d="M9 4V2.8h6V4M8.5 10h7M8.5 14h7M8.5 18h4" />
                </svg>
              </span>
              <p>
                <b>Forms</b>Collect what you need from a client before and
                during coaching.
              </p>
            </li>
            <li>
              <span className={cx('ic')}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 19c0-8 5-13.5 15-14-.3 9.5-5.8 14.5-13 14.5" />
                  <path d="M5 19l7-7" />
                </svg>
              </span>
              <p>
                <b>Nutrition targets</b>Set targets for a client and see what
                they log.
              </p>
            </li>
          </ul>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('subh')}>
            <h2 className={cx('h2')}>Client iPhone app, free</h2>
            <p className={cx('sub')}>
              What your clients carry into the gym. They never pay for it, on
              any plan.
            </p>
          </div>
          <div className={cx('apps')}>
            <article className={cx('app')}>
              <div className={cx('shot c-today')}>
                <ScreenFeatures2 />
              </div>
              <h3 className={cx('h3')}>Today</h3>
              <p>
                Your client opens the app to today’s workout, their streak and
                their newest sticker. One tap starts the session.
              </p>
              <ul className={cx('ticks')}>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Today’s workout on the first screen
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Weekly streak and goal
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Newest sticker they earned
                </li>
              </ul>
            </article>
            <article className={cx('app')}>
              <div className={cx('shot c-log')}>
                <ScreenIndex5 region={region} />
              </div>
              <h3 className={cx('h3')}>Log a workout</h3>
              <p>
                Every set has its weight and reps, with last time’s numbers as a
                guide. Rest timers run between sets.
              </p>
              <ul className={cx('ticks')}>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Weight and reps for every set
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Drop sets and extra sets
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Rest timer between sets
                </li>
              </ul>
            </article>
            <article className={cx('app')}>
              <div className={cx('shot c-swap')}>
                <ScreenFeatures3 />
              </div>
              <h3 className={cx('h3')}>Swap today’s workout</h3>
              <p>
                If you turn it on for a client, they can swap today’s session
                for a past workout or build their own.
              </p>
              <ul className={cx('ticks')}>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Do a past workout instead
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Or build their own as they go
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  You see what they did instead
                </li>
              </ul>
            </article>
            <article className={cx('app')}>
              <div className={cx('shot c-com')}>
                <ScreenFeatures4 />
              </div>
              <h3 className={cx('h3')}>Community and stickers</h3>
              <p>
                Finished workouts earn collectible stickers. Clients share wins
                and cheer each other on, and only your clients see it.
              </p>
              <ul className={cx('ticks')}>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Stickers: animals, landmarks and more
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Wins shared with the group
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  Your posts pinned for everyone
                </li>
              </ul>
            </article>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('close')} style={{ marginTop: '0' }}>
            <div className={cx('photo')} aria-hidden="true" />
            <div>
              <h2 className={cx('h2')}>Try it with your next client</h2>
              <p className={cx('sub')}>
                Build a workout today and invite a client to the app. Free for
                30 days.
              </p>
            </div>
            <div className={cx('cta')}>
              <a className={cx('btn')} href={href('/signup')}>
                Start 30-day free trial
              </a>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
