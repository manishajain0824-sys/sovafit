'use client';

import { useId, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import s from './r7.module.css';
import f from './follow.module.css';
import { FOLLOW_STEPS as STEPS, FOLLOW_SUB, FOLLOW_TAPS, FOLLOW_TITLE } from './follow-copy';
import { dragOffset, isHorizontalDrag, keyTarget, nextAction, nextLabel, settleStep } from './follow-steps';

const DIR = '/site/home';
const N = STEPS.length;
const NAMES = STEPS.map((x) => x.name);

function Pic({ pic, alt }: { pic: string; alt: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- static WebP, sized; Light and Dark twins, the stylesheet shows one */}
      <img className={s.lt} src={`${DIR}/${pic}.webp`} width={1122} height={1368} alt={alt} draggable={false} loading="lazy" decoding="async" />
      {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
      <img className={s.dk} src={`${DIR}/${pic}-dark.webp`} width={1122} height={1368} alt={alt} draggable={false} loading="lazy" decoding="async" />
    </>
  );
}

/**
 * The home page's "Follow one client". Every step's words and picture are in the server HTML. Without JavaScript they
 * are in the page. The phone layout is the default from the first paint (the list is only for scripting off, in the CSS);
 * once this has mounted, aria/inert/roles switch on and you move through by tap,
 * sideways swipe, arrow/Home/End keys or Next. Vertical drags are never taken (touch-action: pan-y pinch-zoom).
 * The step logic is in follow-steps.ts.
 */
export function FollowClient({ ctaHref, ctaLabel }: { ctaHref: string; ctaLabel: string }) {
  const id = useId();
  // false in the server HTML and while hydrating, true afterwards (this is what switches the layout from list to phone).
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [on, setOn] = useState(0);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const track = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const drag = useRef({ id: -1, x: 0, y: 0, dx: 0, t0: 0, base: 0, active: false, moved: false });

  const go = (n: number, focus = false) => {
    setOn(n);
    const t = track.current;
    if (t) {
      // From the keyboard the strip jumps (no slide); from a tap, Next or a swipe it slides.
      if (focus) t.dataset.jump = '';
      else delete t.dataset.jump;
      t.style.transform = `translate3d(${-100 * n}%,0,0)`;
    }
    if (focus) tabs.current[n]?.focus();
  };

  const onTabKey = (e: KeyboardEvent, i: number) => {
    const n = keyTarget(e.key, i, N);
    if (n === null) return;
    e.preventDefault();
    go(n, true);
  };
  const next = () => {
    const a = nextAction(on, N);
    if (a.reset) setDone({});
    go(a.step);
  };
  /** `byKey`: Enter or Space (a click without a pointer), so a swipe just before it doesn't swallow it. */
  const tap = (k: number, byKey: boolean) => {
    if (drag.current.moved && !byKey) return;
    setDone((d) => ({ ...d, [k]: !d[k] }));
  };

  const down = (e: PointerEvent) => {
    // A second finger never takes over the swipe of the first.
    if (e.button || !e.isPrimary) return;
    const d = drag.current;
    Object.assign(d, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, t0: e.timeStamp, moved: false, active: false });
    const t = track.current;
    if (t && view.current) {
      // Catch the strip mid-slide: start from where it is on screen.
      d.base = new DOMMatrix(getComputedStyle(t).transform).m41 + on * view.current.clientWidth;
      delete t.dataset.jump;
    }
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d.id !== e.pointerId || d.id < 0) return;
    d.dx = e.clientX - d.x;
    const t = track.current;
    if (!t) return;
    if (!d.active) {
      if (!isHorizontalDrag(d.dx, e.clientY - d.y)) return;
      d.active = true;
      d.moved = true;
      t.dataset.drag = '';
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is gone: the drag just ends */
      }
    }
    t.style.transform = `translate3d(calc(${-100 * on}% + ${d.base + dragOffset(d.dx, on, N)}px),0,0)`;
  };
  const end = (e: PointerEvent) => {
    const d = drag.current;
    if (d.id !== e.pointerId || d.id < 0) return;
    d.id = -1;
    const t = track.current;
    if (!d.active || !t) return;
    d.active = false;
    delete t.dataset.drag;
    void t.offsetWidth; // let the strip animate from where the finger left it
    go(settleStep({ dx: d.dx, width: view.current?.clientWidth ?? 1, elapsedMs: e.timeStamp - d.t0, current: on, count: N, cancelled: e.type === 'pointercancel' }));
  };

  const tapInfo = FOLLOW_TAPS[on];
  const hint = tapInfo ? tapInfo.hint[+!!done[on]] : 'Sample client';
  const last = on === N - 1;

  return (
    <div className={f.fc} data-follow="">
      <div className={s.head}>
        <h2 className={s.h2}>{FOLLOW_TITLE}</h2>
        <p className={s.sub}>{FOLLOW_SUB}</p>
      </div>
      <div className={f.body}>
        <div className={f.rail} role="tablist" aria-label="The five steps">
          {STEPS.map((st, i) => (
            <button
              key={st.key}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-t${i}`}
              aria-controls={`${id}-panel`}
              aria-selected={i === on}
              tabIndex={i === on ? 0 : -1}
              className={`${f.tab} ${i < on ? f.tabDone : ''}`}
              onClick={() => go(i)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {st.name}
            </button>
          ))}
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`${f.seg} ${i < on ? f.segDone : ''} ${i === on ? f.segNext : ''}`} style={{ left: `${10 + 20 * i}%` }} aria-hidden="true">
              <i />
            </span>
          ))}
        </div>
        <div className={`${f.stage} ${last ? f.last : ''}`} id={`${id}-panel`} role={ready ? 'tabpanel' : undefined} aria-labelledby={ready ? `${id}-t${on}` : undefined}>
          <div className={f.says} aria-live={ready ? 'polite' : undefined}>
            {STEPS.map((st, i) => (
              <p key={st.key} className={`${f.say} ${i === on ? f.sayOn : ''}`} style={{ '--i': i } as CSSProperties} aria-hidden={ready ? i !== on : undefined}>
                <b className={f.nm}>{st.name}. </b>
                {st.say.split(/(Step-Down)/).map((part, n) => (part === 'Step-Down' ? <span key={n} className={f.oneLine}>{part}</span> : part))}
              </p>
            ))}
          </div>
          <div className={f.phone} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
            <div className={f.view} ref={view}>
              <div className={f.track} ref={track}>
                {STEPS.map((st, i) => {
                  const t = FOLLOW_TAPS[i];
                  const pressed = !!done[i];
                  const shown = st.after && pressed ? st.after : st;
                  const off = ready && i !== on;
                  return (
                    <div key={st.key} className={f.shot} style={{ '--i': i } as CSSProperties} aria-hidden={off || undefined} inert={off}>
                      <Pic pic={shown.pic} alt={shown.alt} />
                      {t && ready ? (
                        <button
                          type="button"
                          className={`${f.tapBtn} ${i === 2 ? f.tapTrack : f.tapAdapt} ${pressed ? f.used : ''}`}
                          aria-label={t.label[+pressed]}
                          aria-pressed={i === 2 ? pressed : undefined}
                          onClick={(e) => tap(i, e.detail === 0)}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <p className={`${f.hint} ${tapInfo ? f.try : ''}`} role={ready ? 'status' : undefined}>
            {hint}
          </p>
          <div className={f.go}>
            <a className={`${s.btn} ${f.ask}`} href={ctaHref}>
              {ctaLabel}
            </a>
            <button type="button" className={`${f.next} ${last ? f.again : ''}`} onClick={next}>
              <span>{nextLabel(on, NAMES)}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
