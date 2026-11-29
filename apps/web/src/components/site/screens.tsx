// The app screens drawn in HTML from the real app’s colours and fonts, with invented demo data (Maya T., Dana K.).
// From the approved mockup (sovafit-ops/mockups/website-final). Units follow the visitor’s region (lb or kg).
import type { CSSProperties } from 'react';
import { cx } from './cx';
import type { Region } from '@/lib/marketing/region';

export function ScreenIndex1({ region }: { region: Region }) {
  return (
    <div className={cx('ph')}>
      <div className={cx('scr s-log')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('hd')}>
          <span className={cx('x')}>×</span>
          <b>Monday Lower</b>
          <span>Exercise 2 of 4</span>
        </div>
        <div className={cx('ex')}>
          <div className={cx('th')} />
          <div>
            <b>Hack Squat</b>
            <span>Rest 1:30</span>
            <span>
              Last: {region === 'us' && <span>180 lb</span>}
              {region === 'in' && <span>80 kg</span>} × 10
            </span>
          </div>
        </div>
        <div className={cx('chips')}>
          <span>Note</span>
          <span>Swap</span>
          <span>+ Exercise</span>
          <span>···</span>
        </div>
        <div className={cx('sets')}>
          <div className={cx('row h')}>
            <span>SET</span>
            <span>
              {region === 'us' && <span>LB</span>}
              {region === 'in' && <span>KG</span>}
            </span>
            <span>REPS</span>
            <span />
            <span />
          </div>
          <div className={cx('row')}>
            <b>1</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i className={cx('done')} />
            <u>···</u>
          </div>
          <div className={cx('row')}>
            <b>2</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i className={cx('done')} />
            <u>···</u>
          </div>
          <div className={cx('row')}>
            <b>3</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i />
            <u>···</u>
          </div>
        </div>
        <div className={cx('more')}>
          <span>↓ Drop set</span>
          <span>+ Add set</span>
        </div>
        <div className={cx('all')}>Mark all</div>
        <div className={cx('rest')}>
          <span>Rest</span>
          <b>1:12</b>
          <span>Skip</span>
        </div>
      </div>
    </div>
  );
}

export function ScreenIndex2() {
  return (
    <div className={cx('ph')}>
      <div className={cx('scr s-com')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('top')}>
          <div>
            <p className={cx('ttl ser')}>Community</p>
            <span>Northside Strength · 18 members</span>
          </div>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 004 0" />
            </svg>
          </i>
        </div>
        <div className={cx('share')}>
          <span className={cx('av')}>DK</span>Share a win or ask the group…
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="M20.5 15.5l-5-5-9 8.5" />
            </svg>
          </i>
        </div>
        <div className={cx('chips')}>
          <span className={cx('on')}>All</span>
          <span>From Maya</span>
          <span>Wins</span>
        </div>
        <div className={cx('post')}>
          <div className={cx('who')}>
            <span className={cx('av')}>DK</span>
            <div>
              <b>Dana K.</b>
              <span>3h</span>
            </div>
          </div>
          <div className={cx('win')}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static sticker, already sized (no image optimizer on this host) */}
            <img src="/site/s-taj-mahal.png" alt="" width="54" height="54" />
            <span>50th workout. Taj Mahal earned.</span>
          </div>
          <div className={cx('acts')}>
            <span className={cx('mine')}>+ React</span>
            <span>4 comments</span>
          </div>
        </div>
        <div className={cx('post')}>
          <div className={cx('who')}>
            <span className={cx('av')}>MT</span>
            <div>
              <b>
                Maya T.<em>Coach</em>
              </b>
              <span>Yesterday</span>
            </div>
          </div>
          <p>
            New block starts Monday. Deload this week, so keep two reps in the
            tank.
          </p>
          <div className={cx('acts')}>
            <span>+ React</span>
            <span>Comment</span>
          </div>
        </div>
        <div className={cx('tabs')}>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
            Today
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
            </svg>
            Workouts
          </span>
          <span className={cx('on')}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="3" />
              <circle cx="17" cy="10" r="2.3" />
              <path d="M3.5 19c.5-3 2.6-4.7 5.5-4.7s5 1.7 5.5 4.7M15.5 14.6c2.3.2 3.8 1.6 4.3 4.4" />
            </svg>
            Community
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 7c-1-2.5-3-3.5-5-2.5-3 1.5-2.5 7 0 11 1.5 2.5 3 3.5 5 2.5 2 1 3.5 0 5-2.5 2.5-4 3-9.5 0-11-2-1-4 0-5 2.5zM12 7c0-1.5.5-3 2-4" />
            </svg>
            Food
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="8.5" r="3.8" />
              <path d="M4.5 20.5c.8-4 3.6-6 7.5-6s6.7 2 7.5 6" />
            </svg>
            You
          </span>
        </div>
      </div>
    </div>
  );
}

export function ScreenIndex3() {
  return (
    <div className={cx('ph')}>
      <div className={cx('scr s-today')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('tools')}>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 004 0" />
            </svg>
          </i>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
          </i>
          <b>DK</b>
        </div>
        <p className={cx('hi ser')}>Hi Dana</p>
        <p className={cx('dt')}>Monday, 30 November</p>
        <div className={cx('tw')}>
          <small>Today’s workout</small>
          <span className={cx('swap')}>⇄ Swap</span>
          <b className={cx('ser')}>Monday Lower</b>
          <em>4 exercises | 11 sets</em>
          <br />
          <span className={cx('go')}>Start workout ›</span>
        </div>
        <div className={cx('two')}>
          <div>
            <small>Streak</small>
            <b className={cx('ser')}>6 weeks</b>
            <span>2 of 3 this week</span>
            <i className={cx('bar')} />
          </div>
          <div>
            <small>Newest sticker</small>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static sticker, already sized (no image optimizer on this host) */}
            <img src="/site/s-golden-gate.png" alt="" width="54" height="54" />
          </div>
        </div>
        <div className={cx('tabs')}>
          <span className={cx('on')}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
            Today
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
            </svg>
            Workouts
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="3" />
              <circle cx="17" cy="10" r="2.3" />
              <path d="M3.5 19c.5-3 2.6-4.7 5.5-4.7s5 1.7 5.5 4.7M15.5 14.6c2.3.2 3.8 1.6 4.3 4.4" />
            </svg>
            Community
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 7c-1-2.5-3-3.5-5-2.5-3 1.5-2.5 7 0 11 1.5 2.5 3 3.5 5 2.5 2 1 3.5 0 5-2.5 2.5-4 3-9.5 0-11-2-1-4 0-5 2.5zM12 7c0-1.5.5-3 2-4" />
            </svg>
            Food
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="8.5" r="3.8" />
              <path d="M4.5 20.5c.8-4 3.6-6 7.5-6s6.7 2 7.5 6" />
            </svg>
            You
          </span>
        </div>
      </div>
    </div>
  );
}

export function ScreenIndex4({ region }: { region: Region }) {
  return (
    <div
      className={cx('bw')}
      role="img"
      aria-label="The Sovafit coach website, workout builder with a warm-up section and a superset"
    >
      <div className={cx('bar')}>
        <i />
        <i />
        <i />
      </div>
      <div className={cx('site')}>
        <div className={cx('side')}>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="-6 -42 351.71 102"
            role="img"
            aria-label="Sovafit"
          >
            <g transform="translate(-27.348 -52.46) scale(0.10223)">
              <path
                d="M511 203 A111 75 0 0 0 511 353 H800 A144 144 0 0 1 944 497 V671.62 A45 45 0 0 1 929.52 704.69 L626.75 984.17 L323.98 704.69 A45 45 0 0 1 309.5 671.62 V440"
                fill="none"
                stroke="#8E5030"
                strokeWidth="84"
                strokeLinejoin="miter"
                strokeMiterlimit="10"
              />
              <path
                d="M508 161 H940 C906 201 875 245 811 245 H508 Z"
                fill="#8E5030"
              />
              <path
                d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
                fill="#8E5030"
              />
              <path
                d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
                transform="matrix(-1 0 0 1 1253.5 0)"
                fill="#8E5030"
              />
              <circle cx="455" cy="600" r="58" fill="#8E5030" />
              <circle cx="798.5" cy="600" r="58" fill="#8E5030" />
              <path d="M576.75 628 H676.75 L626.75 742 Z" fill="#8E5030" />
            </g>
            <g transform="translate(95.455 0)">
              <path
                d="M25.05 8.58125 A11.25 7.875 0 0 0 15 4.25 A11.25 7.875 0 0 0 3.75 12.125 A11.25 7.875 0 0 0 15 20 A11.25 7.875 0 0 1 26.25 27.875 A11.25 7.875 0 0 1 15 35.75 A11.25 7.875 0 0 1 4.95 31.41875"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <circle
                cx="57"
                cy="20"
                r="15.75"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M84 0 H93.18 L102 27.8 L110.82 0 H120 L106.59 40 H97.41 Z"
                fill="#171717"
              />
              <circle
                cx="144"
                cy="20"
                r="15.75"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M159.75 0 V40"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M177.25 40 V-2.75 A9 9 0 0 1 186.25 -11.75 H194.25"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M171 4.25 H192.25"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M206 0 V40"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <circle cx="206" cy="-11.25" r="4.85" fill="#171717" />
              <path
                d="M225 -12 V26.75 A9 9 0 0 0 234 35.75 H240"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M218.75 4.25 H240"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
            </g>
          </svg>
          <p className={cx('biz')}>Northside Strength</p>
          <ul>
            <li>Home</li>
            <li>Clients</li>
            <li>Library</li>
            <li className={cx('sub on')}>Workouts</li>
            <li className={cx('sub')}>Programs</li>
            <li>Messages</li>
            <li>Community</li>
          </ul>
        </div>
        <div className={cx('main')}>
          <p className={cx('crumb')}>‹ Workouts</p>
          <p className={cx('ttl')}>Monday Lower</p>
          <div className={cx('tb')}>
            <span>⇅ Reorder</span>
            <span>+ Section</span>
            <span className={cx('pri')}>+ Exercise</span>
          </div>
          <div className={cx('secn')}>
            <b>Warm-Up</b>
            <i>↑</i>
            <i>↓</i>
          </div>
          <div className={cx('it')}>
            <i>1</i>
            <div>
              <b>Hip CARs</b>
              <span>2 × 8 each side</span>
            </div>
          </div>
          <div className={cx('secn')}>
            <b>Main</b>
            <i>↑</i>
            <i>↓</i>
          </div>
          <div className={cx('it sel')}>
            <i>2</i>
            <div>
              <b>Hack Squat</b>
              <span>
                3 × 10 @ {region === 'us' && <span>185 lb</span>}
                {region === 'in' && <span>85 kg</span>} · rest 1:30
              </span>
            </div>
          </div>
          <div className={cx('ss')}>
            <div className={cx('it')}>
              <i>1</i>
              <div>
                <b>Barbell Deadlift</b>
                <span>
                  3 × 8 @ {region === 'us' && <span>225 lb</span>}
                  {region === 'in' && <span>100 kg</span>}
                </span>
              </div>
            </div>
            <div className={cx('link')}>
              <em>Superset</em>
            </div>
            <div className={cx('it')}>
              <i>2</i>
              <div>
                <b>Dumbbell Romanian Deadlift</b>
                <span>
                  3 × 8 @ {region === 'us' && <span>50 lb</span>}
                  {region === 'in' && <span>22.5 kg</span>} each · rest 1:30
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScreenIndex5({ region }: { region: Region }) {
  return (
    <div
      className={cx('ph')}
      role="img"
      aria-label="The Sovafit iPhone app, logging sets and reps for Hack Squat"
    >
      <div className={cx('scr s-log')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('hd')}>
          <span className={cx('x')}>×</span>
          <b>Monday Lower</b>
          <span>Exercise 2 of 4</span>
        </div>
        <div className={cx('ex')}>
          <div className={cx('th')} />
          <div>
            <b>Hack Squat</b>
            <span>Rest 1:30</span>
            <span>
              Last: {region === 'us' && <span>180 lb</span>}
              {region === 'in' && <span>80 kg</span>} × 10
            </span>
          </div>
        </div>
        <div className={cx('chips')}>
          <span>Note</span>
          <span>Swap</span>
          <span>+ Exercise</span>
          <span>···</span>
        </div>
        <div className={cx('sets')}>
          <div className={cx('row h')}>
            <span>SET</span>
            <span>
              {region === 'us' && <span>LB</span>}
              {region === 'in' && <span>KG</span>}
            </span>
            <span>REPS</span>
            <span />
            <span />
          </div>
          <div className={cx('row')}>
            <b>1</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i className={cx('done')} />
            <u>···</u>
          </div>
          <div className={cx('row')}>
            <b>2</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i className={cx('done')} />
            <u>···</u>
          </div>
          <div className={cx('row')}>
            <b>3</b>
            <em>
              {region === 'us' && <span>185</span>}
              {region === 'in' && <span>85</span>}
            </em>
            <em>10</em>
            <i />
            <u>···</u>
          </div>
        </div>
        <div className={cx('more')}>
          <span>↓ Drop set</span>
          <span>+ Add set</span>
        </div>
        <div className={cx('all')}>Mark all</div>
        <div className={cx('rest')}>
          <span>Rest</span>
          <b>1:12</b>
          <span>Skip</span>
        </div>
      </div>
    </div>
  );
}

export function ScreenFeatures1() {
  return (
    <div
      className={cx('bw')}
      role="img"
      aria-label="The Sovafit coach website, client list showing who is on track and who missed a session"
    >
      <div className={cx('bar')}>
        <i />
        <i />
        <i />
      </div>
      <div className={cx('site')}>
        <div className={cx('side')}>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="-6 -42 351.71 102"
            role="img"
            aria-label="Sovafit"
          >
            <g transform="translate(-27.348 -52.46) scale(0.10223)">
              <path
                d="M511 203 A111 75 0 0 0 511 353 H800 A144 144 0 0 1 944 497 V671.62 A45 45 0 0 1 929.52 704.69 L626.75 984.17 L323.98 704.69 A45 45 0 0 1 309.5 671.62 V440"
                fill="none"
                stroke="#8E5030"
                strokeWidth="84"
                strokeLinejoin="miter"
                strokeMiterlimit="10"
              />
              <path
                d="M508 161 H940 C906 201 875 245 811 245 H508 Z"
                fill="#8E5030"
              />
              <path
                d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
                fill="#8E5030"
              />
              <path
                d="M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z"
                transform="matrix(-1 0 0 1 1253.5 0)"
                fill="#8E5030"
              />
              <circle cx="455" cy="600" r="58" fill="#8E5030" />
              <circle cx="798.5" cy="600" r="58" fill="#8E5030" />
              <path d="M576.75 628 H676.75 L626.75 742 Z" fill="#8E5030" />
            </g>
            <g transform="translate(95.455 0)">
              <path
                d="M25.05 8.58125 A11.25 7.875 0 0 0 15 4.25 A11.25 7.875 0 0 0 3.75 12.125 A11.25 7.875 0 0 0 15 20 A11.25 7.875 0 0 1 26.25 27.875 A11.25 7.875 0 0 1 15 35.75 A11.25 7.875 0 0 1 4.95 31.41875"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <circle
                cx="57"
                cy="20"
                r="15.75"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M84 0 H93.18 L102 27.8 L110.82 0 H120 L106.59 40 H97.41 Z"
                fill="#171717"
              />
              <circle
                cx="144"
                cy="20"
                r="15.75"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M159.75 0 V40"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M177.25 40 V-2.75 A9 9 0 0 1 186.25 -11.75 H194.25"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M171 4.25 H192.25"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M206 0 V40"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <circle cx="206" cy="-11.25" r="4.85" fill="#171717" />
              <path
                d="M225 -12 V26.75 A9 9 0 0 0 234 35.75 H240"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
              <path
                d="M218.75 4.25 H240"
                fill="none"
                stroke="#171717"
                strokeWidth="8.5"
                strokeLinecap="butt"
                strokeLinejoin="miter"
              />
            </g>
          </svg>
          <p className={cx('biz')}>Northside Strength</p>
          <ul>
            <li className={cx('')}>Home</li>
            <li className={cx('on')}>Clients</li>
            <li className={cx('')}>Library</li>
            <li className={cx('sub ')}>Workouts</li>
            <li className={cx('sub ')}>Programs</li>
            <li className={cx('')}>Messages</li>
            <li className={cx('')}>Community</li>
          </ul>
        </div>
        <div className={cx('main')}>
          <div
            className={cx('tb')}
            style={{ alignItems: 'center', marginBottom: '0' }}
          >
            <p className={cx('ttl')} style={{ margin: '0' }}>
              Clients<small>12</small>
            </p>
            <span className={cx('pri')}>+ Invite client</span>
          </div>
          <p className={cx('sub2')} style={{ marginTop: '2px' }}>
            3 invites waiting
          </p>
          <div className={cx('find')}>Search clients</div>
          <div className={cx('fl')}>
            <span className={cx('on')}>Active 12</span>
            <span className={cx('miss')}>Missed this week 2</span>
            <span>Invited 3</span>
          </div>
          <div className={cx('tbl')}>
            <div className={cx('r')}>
              <span className={cx('av')}>DK</span>
              <b>Dana K.</b>
              <span className={cx('pill ok')}>On track</span>
              <span className={cx('last')}>Today · Monday Lower</span>
              <span className={cx('wk')}>
                <i style={{ '--v': '92%' } as CSSProperties} />
                92%
              </span>
            </div>
            <div className={cx('r')}>
              <span className={cx('av')}>AS</span>
              <b>Arjun S.</b>
              <span className={cx('pill ok')}>On track</span>
              <span className={cx('last')}>Yesterday · Full Body B</span>
              <span className={cx('wk')}>
                <i style={{ '--v': '88%' } as CSSProperties} />
                88%
              </span>
            </div>
            <div className={cx('r')}>
              <span className={cx('av')}>PN</span>
              <b>Priya N.</b>
              <span className={cx('pill miss')}>Missed 2</span>
              <span className={cx('last')}>5 days ago · Upper A</span>
              <span className={cx('wk')}>
                <i style={{ '--v': '54%' } as CSSProperties} />
                54%
              </span>
            </div>
            <div className={cx('r')}>
              <span className={cx('av')}>LP</span>
              <b>Leo P.</b>
              <span className={cx('pill ok')}>On track</span>
              <span className={cx('last')}>2 days ago · Lower Body A</span>
              <span className={cx('wk')}>
                <i style={{ '--v': '79%' } as CSSProperties} />
                79%
              </span>
            </div>
            <div className={cx('r')}>
              <span className={cx('av')}>SO</span>
              <b>Sam O.</b>
              <span className={cx('pill none')}>Nothing planned</span>
              <span className={cx('last')}>8 days ago · Mobility Flow</span>
              <span className={cx('wk')}>
                <i style={{ '--v': '61%' } as CSSProperties} />
                61%
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScreenFeatures2() {
  return (
    <div
      className={cx('ph')}
      role="img"
      aria-label="The Sovafit iPhone app, Today screen, showing today's workout with a Start workout button"
    >
      <div className={cx('scr s-today')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('tools')}>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 004 0" />
            </svg>
          </i>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
          </i>
          <b>DK</b>
        </div>
        <p className={cx('hi ser')}>Hi Dana</p>
        <p className={cx('dt')}>Monday, 30 November</p>
        <div className={cx('tw')}>
          <small>Today’s workout</small>
          <span className={cx('swap')}>⇄ Swap</span>
          <b className={cx('ser')}>Monday Lower</b>
          <em>4 exercises | 11 sets</em>
          <br />
          <span className={cx('go')}>Start workout ›</span>
        </div>
        <div className={cx('two')}>
          <div>
            <small>Streak</small>
            <b className={cx('ser')}>6 weeks</b>
            <span>2 of 3 this week</span>
            <i className={cx('bar')} />
          </div>
          <div>
            <small>Newest sticker</small>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static sticker, already sized (no image optimizer on this host) */}
            <img src="/site/s-golden-gate.png" alt="" width="54" height="54" />
          </div>
        </div>
        <div className={cx('tabs')}>
          <span className={cx('on')}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
            Today
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
            </svg>
            Workouts
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="3" />
              <circle cx="17" cy="10" r="2.3" />
              <path d="M3.5 19c.5-3 2.6-4.7 5.5-4.7s5 1.7 5.5 4.7M15.5 14.6c2.3.2 3.8 1.6 4.3 4.4" />
            </svg>
            Community
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 7c-1-2.5-3-3.5-5-2.5-3 1.5-2.5 7 0 11 1.5 2.5 3 3.5 5 2.5 2 1 3.5 0 5-2.5 2.5-4 3-9.5 0-11-2-1-4 0-5 2.5zM12 7c0-1.5.5-3 2-4" />
            </svg>
            Food
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="8.5" r="3.8" />
              <path d="M4.5 20.5c.8-4 3.6-6 7.5-6s6.7 2 7.5 6" />
            </svg>
            You
          </span>
        </div>
      </div>
    </div>
  );
}

export function ScreenFeatures3() {
  return (
    <div
      className={cx('ph')}
      role="img"
      aria-label="The Sovafit iPhone app, the sheet for swapping today's workout for a past workout or building your own"
    >
      <div className={cx('scr s-swap')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('under')}>
          <p className={cx('ttl ser')}>Workouts</p>
          <div className={cx('card')}>
            <small>TODAY · MON 30</small>
            <b className={cx('ser')}>Monday Lower</b>
          </div>
        </div>
        <div className={cx('sheet')}>
          <h4>
            Swap today’s workout <i>×</i>
          </h4>
          <p>
            Monday Lower stays on today as “Swapped”, and your coach can see
            what you did instead.
          </p>
          <div className={cx('own')}>
            <i>+</i>
            <div>
              <b>Build my own</b>
              <span>Add exercises as you go</span>
            </div>
            <span>›</span>
          </div>
          <p className={cx('lab')}>DO A PAST WORKOUT</p>
          <div className={cx('past')}>
            <div>
              <b>Monday Upper</b>
              <span>Last done Mon 23</span>
            </div>
            <span>›</span>
          </div>
          <div className={cx('past')}>
            <div>
              <b>Lower Body A</b>
              <span>Last done Fri 27</span>
            </div>
            <span>›</span>
          </div>
          <div className={cx('past')}>
            <div>
              <b>Full Body Circuit</b>
              <span>Last done Nov 14</span>
            </div>
            <span>›</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScreenFeatures4() {
  return (
    <div
      className={cx('ph')}
      role="img"
      aria-label="The Sovafit iPhone app, Community screen, where a client shares a win with a sticker"
    >
      <div className={cx('scr s-com')}>
        <div className={cx('st')}>
          <span>9:41</span>
          <i />
        </div>
        <div className={cx('top')}>
          <div>
            <p className={cx('ttl ser')}>Community</p>
            <span>Northside Strength · 18 members</span>
          </div>
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9a6 6 0 0112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 004 0" />
            </svg>
          </i>
        </div>
        <div className={cx('share')}>
          <span className={cx('av')}>DK</span>Share a win or ask the group…
          <i>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="M20.5 15.5l-5-5-9 8.5" />
            </svg>
          </i>
        </div>
        <div className={cx('chips')}>
          <span className={cx('on')}>All</span>
          <span>From Maya</span>
          <span>Wins</span>
        </div>
        <div className={cx('post')}>
          <div className={cx('who')}>
            <span className={cx('av')}>DK</span>
            <div>
              <b>Dana K.</b>
              <span>3h</span>
            </div>
          </div>
          <div className={cx('win')}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static sticker, already sized (no image optimizer on this host) */}
            <img src="/site/s-taj-mahal.png" alt="" width="54" height="54" />
            <span>50th workout. Taj Mahal earned.</span>
          </div>
          <div className={cx('acts')}>
            <span className={cx('mine')}>+ React</span>
            <span>4 comments</span>
          </div>
        </div>
        <div className={cx('post')}>
          <div className={cx('who')}>
            <span className={cx('av')}>MT</span>
            <div>
              <b>
                Maya T.<em>Coach</em>
              </b>
              <span>Yesterday</span>
            </div>
          </div>
          <p>Deload week, go easy.</p>
        </div>
        <div className={cx('tabs')}>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="5" width="16" height="15" rx="3" />
              <path d="M4 10h16M9 3v4M15 3v4" />
            </svg>
            Today
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
            </svg>
            Workouts
          </span>
          <span className={cx('on')}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="3" />
              <circle cx="17" cy="10" r="2.3" />
              <path d="M3.5 19c.5-3 2.6-4.7 5.5-4.7s5 1.7 5.5 4.7M15.5 14.6c2.3.2 3.8 1.6 4.3 4.4" />
            </svg>
            Community
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 7c-1-2.5-3-3.5-5-2.5-3 1.5-2.5 7 0 11 1.5 2.5 3 3.5 5 2.5 2 1 3.5 0 5-2.5 2.5-4 3-9.5 0-11-2-1-4 0-5 2.5zM12 7c0-1.5.5-3 2-4" />
            </svg>
            Food
          </span>
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="8.5" r="3.8" />
              <path d="M4.5 20.5c.8-4 3.6-6 7.5-6s6.7 2 7.5 6" />
            </svg>
            You
          </span>
        </div>
      </div>
    </div>
  );
}
