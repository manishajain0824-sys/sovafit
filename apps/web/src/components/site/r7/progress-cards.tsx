import s from './r7.module.css';
import f from './follow.module.css';

// The two "Progress you can measure" pictures, drawn (not screenshots) so the line can draw and the number can count.
// Same sample numbers as the captures they replace (Dana's Metrics tab).
const LIFTS = [
  { name: 'Barbell Deadlift', last: 'Last: 220 lb × 10 · Fri 4 Dec', to: 225, change: 'No change', up: false },
  { name: 'Barbell Bench Press - Medium Grip', last: 'Last: 100 lb × 6 · Sat 5 Dec', to: 100, change: '+10 lb', up: true },
  { name: 'Barbell Squat', last: 'Last: 88 lb × 5 · Sun 6 Dec', to: 95, change: 'No change', up: false },
] as const;

export function ProgressCards() {
  return (
    <>
      <div className={`${s.shot} ${s.mStrength}`}>
        <div className={`${f.pg} ${f.draw}`} data-move="draw">
          <div className={f.pgsB}>
            <div className={f.pgsH}>
              <b className={f.serif}>Strength</b>
              <span>Heaviest weight lifted per exercise, from logged workouts</span>
            </div>
            <div className={f.pgsL}>
              {LIFTS.map((l) => (
                <div key={l.name} className={f.pgsR}>
                  <div>
                    <b>{l.name}</b>
                    <span>{l.last}</span>
                  </div>
                  <svg viewBox="0 0 60 20" aria-hidden="true">
                    <path pathLength={1} d={l.up ? 'M1 19L59 1' : 'M1 10L59 10'} stroke="var(--ink)" strokeWidth={2.2} />
                  </svg>
                  <div>
                    <b>
                      <i data-from={0} data-to={l.to}>
                        {l.to}
                      </i>{' '}
                      lb
                    </b>
                    <span className={l.up ? f.gain : undefined}>{l.change}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className={s.shot}>
        <div className={`${f.pg} ${f.pgw} ${f.draw}`} data-move="draw" role="img" aria-label="Weight card: 178.5 lb, down 1.5 lb, yesterday, logged by Dana">
          <div aria-hidden="true">
            <span style={{ left: '4.4%', top: '12.5%', fontSize: 'max(12px,3.4cqw)', fontWeight: 600 }}>Weight</span>
            <span style={{ right: '3.8%', top: '12.5%', fontSize: 'max(12px,3.4cqw)', fontWeight: 700 }}>-1.5 lb</span>
            <span className={f.serif} style={{ left: '4.4%', top: '41%', fontSize: '7.9cqw' }}>
              <i data-from={180} data-to={178.5} data-dp={1}>
                178.5
              </i>
              <small className={f.unit}> lb</small>
            </span>
            <span style={{ left: '4.4%', top: '73.5%', fontSize: 'max(12px,3.4cqw)', fontWeight: 500, color: 'var(--muted)' }}>Yesterday · logged by Dana</span>
            <svg style={{ left: '64%', top: '35%', width: '30.6%', height: '27%' }} viewBox="0 0 222 67" preserveAspectRatio="none">
              <path pathLength={1} d="M0 0Q60 22 126 42T222 67" stroke="var(--ct-primary)" strokeWidth={7} />
            </svg>
          </div>
        </div>
      </div>
    </>
  );
}
