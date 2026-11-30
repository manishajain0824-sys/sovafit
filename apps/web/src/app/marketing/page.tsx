import type { Metadata } from 'next';
import { cx } from '@/components/site/cx';
import { SiteShell } from '@/components/site/shell';
import { loadSite, type SitePageProps, price } from '@/components/site/site';
import {
  ScreenIndex1,
  ScreenIndex2,
  ScreenIndex3,
  ScreenIndex4,
  ScreenIndex5,
} from '@/components/site/screens';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit' },
  description:
    'Coaching software for personal trainers: build programs on the coach website, clients train with the free iPhone app.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href, claims } = site;
  return (
    <SiteShell site={site} current="home">
      <section className={cx('hero')}>
        <div className={cx('wrap in')}>
          <div className={cx('copy')}>
            <h1 className={cx('h1')}>
              Write the program. Your clients take it to the gym.
            </h1>
            <p className={cx('lede')}>
              Build workouts on the coach website. Clients train and log every
              set in a free iPhone app.
            </p>
            <div className={cx('cta')} data-herocta="">
              <a className={cx('btn')} href={href('/signup')}>
                Start 30-day free trial
              </a>
              <small>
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
                No card needed
              </small>
            </div>
            <ul className={cx('facts')}>
              <li>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="9" cy="8" r="3.5" />
                  <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
                  <path d="M16 4.8a3.5 3.5 0 010 6.4M18.5 14.8c1.7.8 2.7 2.5 3 5.2" />
                </svg>
                30-day trial, then free for up to 5 clients
              </li>
              <li>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
                  <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
                  <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
                  <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
                </svg>
                Plan on any computer
              </li>
              <li>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="6.5" y="2.5" width="11" height="19" rx="2.8" />
                  <path d="M10.5 18.5h3" />
                </svg>
                Free iPhone app for your clients
              </li>
            </ul>
          </div>
          <div
            className={cx('trio')}
            role="img"
            aria-label="Three screens of the Sovafit iPhone app: logging sets, today's workout, and the client community"
          >
            <div className={cx('slot s2')}>
              <ScreenIndex1 region={region} />
            </div>
            <div className={cx('slot s3')}>
              <ScreenIndex2 />
            </div>
            <div className={cx('slot s1')}>
              <ScreenIndex3 />
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>What you write is what they see</h2>
            <p className={cx('sub')}>
              Maya builds Monday Lower on the coach website. It’s waiting in
              Dana’s app when she walks into the gym, with last time’s numbers
              beside every set.
            </p>
          </div>
          <div className={cx('stage')}>
            <div className={cx('grid')}>
              <ScreenIndex4 region={region} /> <ScreenIndex5 region={region} />
            </div>
          </div>
          <div className={cx('caps')}>
            <div>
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
                  <rect x="2.5" y="4" width="19" height="13" rx="2" />
                  <path d="M8.5 21h7M12 17v4" />
                </svg>
              </span>
              <p>
                <b>On the coach website</b>Build workouts with sections and
                supersets, then lay them out week by week as a program.
              </p>
            </div>
            <div>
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
                  <rect x="6.5" y="2.5" width="11" height="19" rx="2.8" />
                  <path d="M10.5 18.5h3" />
                </svg>
              </span>
              <p>
                <b>In your client’s app</b>Weight and reps for every set, the
                previous session as a guide, and a rest timer between sets.
              </p>
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head')}>
            <h2 className={cx('h2')}>How it works</h2>
            <p className={cx('sub')}>
              One plan, two screens. You work at your desk, your clients work on
              the gym floor.
            </p>
          </div>
          <div className={cx('how')}>
            <article className={cx('card')}>
              <div
                className={cx('pic')}
                style={{ backgroundImage: 'url(/site/coach.webp)' }}
                role="img"
                aria-label="A coach talking a client through a set on a machine"
              />
              <h3 className={cx('h3')}>For you, the coach</h3>
              <ol>
                <li>
                  <span>
                    <b>Build a program.</b> Put workouts together from your
                    exercise library and set them week by week.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Invite your clients.</b> They get an email and download
                    the free app.
                  </span>
                </li>
                <li>
                  <span>
                    <b>See who trained.</b> Your client list shows logged
                    sessions, missed ones and swaps.
                  </span>
                </li>
              </ol>
            </article>
            <article className={cx('card')}>
              <div
                className={cx('pic')}
                style={{
                  backgroundImage: 'url(/site/ropes.webp)',
                  backgroundPosition: 'center 30%',
                }}
                role="img"
                aria-label="An athlete training with battle ropes"
              />
              <h3 className={cx('h3')}>For your clients</h3>
              <ol>
                <li>
                  <span>
                    <b>Open today’s workout.</b> It’s on the first screen, one
                    tap to start.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Log every set.</b> Weight, reps and rest, with the
                    previous session alongside.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Collect stickers.</b> Finished workouts earn stickers
                    they can share in your private community.
                  </span>
                </li>
              </ol>
            </article>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head split')}>
            <div>
              <h2 className={cx('h2')}>All coaching features on every plan</h2>
              <p className={cx('sub')}>
                No add-ons. Coach plans differ only by how many active clients
                you coach.
              </p>
            </div>
            <a className={cx('tlink')} href={href('/features')}>
              See every feature
            </a>
          </div>
          <div className={cx('inc')}>
            <div className={cx('panel')}>
              <h3 className={cx('h3')}>
                Your coach website <small>For you</small>
              </h3>
              <ul className={cx('feat')}>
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
                    <b>Programs</b>
                    <span>Lay workouts out week by week</span>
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
                      <path d="M9 6h11M9 12h11M9 18h11" />
                      <circle cx="4.5" cy="6" r="1.2" />
                      <circle cx="4.5" cy="12" r="1.2" />
                      <circle cx="4.5" cy="18" r="1.2" />
                    </svg>
                  </span>
                  <p>
                    <b>Workout builder</b>
                    <span>Sections, supersets, reps, load and rest</span>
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
                      <circle cx="9" cy="8" r="3.5" />
                      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
                      <path d="M16 4.8a3.5 3.5 0 010 6.4M18.5 14.8c1.7.8 2.7 2.5 3 5.2" />
                    </svg>
                  </span>
                  <p>
                    <b>Client list</b>
                    <span>Who trained, who missed a session</span>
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
                    <b>Messages</b>
                    <span>Talk to each client in one place</span>
                  </p>
                </li>
                <li>
                  <span className={cx('ic')}>
                    <InjuryIcon />
                  </span>
                  <p>
                    <b>Injuries and limitations</b>
                    <span>On a body map, with a reminder as you plan</span>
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
                    <b>Forms</b>
                    <span>Intake and check-in questions</span>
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
                    <b>Nutrition targets</b>
                    <span>Set daily goals per client</span>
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
                    <b>InBody and progress</b>
                    <span>Body scans and results over time</span>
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
                    <b>Community</b>
                    <span>A private group for your clients</span>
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
                      <path d="M2.5 12h2M19.5 12h2M6.5 8v8M17.5 8v8M4.5 9.5v5M19.5 9.5v5M6.5 12h11" />
                    </svg>
                  </span>
                  <p>
                    <b>Exercise library</b>
                    <span>Add your own, with YouTube how-tos</span>
                  </p>
                </li>
              </ul>
            </div>
            <div className={cx('panel')}>
              <h3 className={cx('h3')}>
                Client iPhone app <small>Free for them</small>
              </h3>
              <ul className={cx('feat')}>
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
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
                    </svg>
                  </span>
                  <p>
                    <b>Today</b>
                    <span>Today’s workout, streak and newest sticker</span>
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
                      <circle cx="12" cy="12" r="9" />
                      <path d="M8 12.5l3 3 5-6" />
                    </svg>
                  </span>
                  <p>
                    <b>Workout logging</b>
                    <span>Every set, with rest timers</span>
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
                      <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />
                    </svg>
                  </span>
                  <p>
                    <b>Swap a session</b>
                    <span>Only if you turn it on for them</span>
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
                      <path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z" />
                    </svg>
                  </span>
                  <p>
                    <b>Collectible stickers</b>
                    <span>Animals, dinosaurs, landmarks and more</span>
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
                    <b>Message their coach</b>
                    <span>Questions go straight to you</span>
                  </p>
                </li>
                <li>
                  <span className={cx('ic')}>
                    <InjuryIcon />
                  </span>
                  <p>
                    <b>Tell you what hurts</b>
                    <span>Add an injury from the app, so you know</span>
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
                    <b>Their progress</b>
                    <span>Lifts, InBody scans and body results</span>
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
                    <b>Nutrition log</b>
                    <span>Meals logged against your targets</span>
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
                    <b>Community</b>
                    <span>Share wins with the group</span>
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
                      <path d="M7 18.5h10.5a4 4 0 00.6-7.95A6 6 0 006.6 9.1 4.7 4.7 0 007 18.5z" />
                      <path d="M3 3l18 18" />
                    </svg>
                  </span>
                  <p>
                    <b>Log without signal</b>
                    <span>Workouts sync when you’re back online</span>
                  </p>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('head split')}>
            <div>
              <h2 className={cx('h2')}>Pay for the clients you coach</h2>
              <p className={cx('sub')}>
                Free for 30 days with up to 15 clients. After that, stay free
                with up to 5.
              </p>
            </div>
            <a className={cx('tlink')} href={href('/pricing')}>
              See all plans
            </a>
          </div>
          <div className={cx('plans')}>
            <a className={cx('plan')} href={href('/pricing')}>
              <h3>Free</h3>
              <p className={cx('n')}>Up to 5 clients</p>
              <p className={cx('p')}>
                <span data-p="free.m">{price(region, 'free.m')}</span>
                <small>always</small>
              </p>
              <span className={cx('go')}>See plan</span>
            </a>{' '}
            <a className={cx('plan')} href={href('/pricing')}>
              <h3>Solo</h3>
              <p className={cx('n')}>Up to 15 clients</p>
              <p className={cx('p')}>
                <span data-p="solo.m">{price(region, 'solo.m')}</span>
                <small>a month</small>
              </p>
              <span className={cx('go')}>See plan</span>
            </a>{' '}
            <a className={cx('plan pop')} href={href('/pricing')}>
              <h3>Pro</h3>
              <p className={cx('n')}>Up to 30 clients</p>
              <p className={cx('p')}>
                <span data-p="pro.m">{price(region, 'pro.m')}</span>
                <small>a month</small>
              </p>
              <span className={cx('go')}>See plan</span>
            </a>{' '}
            <a className={cx('plan')} href={href('/pricing')}>
              <h3>Studio</h3>
              <p className={cx('n')}>Up to 50 clients</p>
              <p className={cx('p')}>
                <span data-p="studio.m">{price(region, 'studio.m')}</span>
                <small>a month</small>
              </p>
              <span className={cx('go')}>See plan</span>
            </a>
          </div>
          <div className={cx('pfoot')}>
            <p>Your clients never pay for the app.</p>
          </div>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap')}>
          <div className={cx('fgrid2')}>
            <div className={cx('head')}>
              <h2 className={cx('h2')}>Questions coaches ask first</h2>
              <p className={cx('sub')}>
                Something else?{' '}
                <a className={cx('tlink')} href={href('/contact')}>
                  Send us a message
                </a>
                .
              </p>
            </div>
            <div className={cx('faq')}>
              <details>
                <summary>
                  Do my clients pay for the app?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  No. The Sovafit iPhone app is free for your clients on every
                  plan, including Free.
                </p>
              </details>
              <details>
                <summary>
                  Do I need a card to start the trial?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  No. Sign up with your email and get every feature for 30 days,
                  for up to 15 clients.
                </p>
              </details>
              <details>
                <summary>
                  What happens when the trial ends?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  You move to the Free plan for up to 5 clients unless you
                  choose a paid plan. Nothing is deleted.
                </p>
              </details>
              <details>
                <summary>
                  Are some features only on bigger plans?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>
                  No. Coach plans differ only by how many active clients you
                  coach.
                </p>
              </details>
              <details>
                <summary>
                  Can I change or cancel any time?
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                {claims.checkoutLive ? (
                  <p>
                    Yes. Upgrades start right away. Downgrades and cancellations
                    take effect at the end of the period you’ve paid for.
                  </p>
                ) : (
                  <p>
                    Yes. Paid plans aren’t open yet, so there is nothing to
                    cancel: the trial and the Free plan need no card.
                  </p>
                )}
              </details>
            </div>
          </div>
          <div className={cx('close')}>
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

/** Injuries and limitations: a plaster. */
function InjuryIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.8" y="8" width="18.4" height="8" rx="4" transform="rotate(-45 12 12)" />
      <path d="M10 10h.01M14 10h.01M10 14h.01M14 14h.01" />
    </svg>
  );
}
