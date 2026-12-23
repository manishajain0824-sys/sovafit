'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';
import { errorMessage, smartFilter, type AssessmentSlot, type ErrorCode, type NextAssessment } from '@caltracker/shared';
import { Button, ErrorText, SearchBox } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { initialsOf } from '@/components/forms/client-pick';
import { failureCode } from '@/lib/action-errors';
import { NAV_ICONS } from '../nav-icons';
import type { AssessmentTemplate, LibraryTest } from '../clients/[clientId]/assessments/load';
import { StartDialog } from '../clients/[clientId]/assessments/start-dialog';
import { retestDefaultKeys } from './actions';
import { startFilledForm } from './forms/filled/actions';
import styles from './assessments.module.css';

export type HeroClient = {
  id: string;
  firstName: string;
  lastName: string;
  /** "Retest 1 due" (the status chip's words). */
  status: string;
  next: NextAssessment;
  /** The current cycle, for "Same as Initial" when a retest starts here. */
  currentCycleId: string | null;
};

/** A form the Questionnaire side can start (Home passes its list of the workspace's forms). */
export type HomeCardForm = { id: string; name: string; /** null: saved by a newer version, so it can't be opened (Pinned forms disables it too). */ outline?: string | null };

/** Home's box when its data couldn't be read: a line with Retry (a fresh load of Home) instead of an error page. */
export function RunHeroError() {
  return (
    <section className={cx(styles.hero, styles.heroPlain)} aria-labelledby="run-hero-error-title" data-testid="run-hero">
      <h2 id="run-hero-error-title" className={styles.heroTitle}>
        Run an assessment
      </h2>
      <ErrorText code="assessment_box_load_failed" />
      <a href="/home" className={cx('tap-inline', styles.heroError)}>
        Retry
      </a>
    </section>
  );
}

/** Home's picture card: our own copper silk (800 × 520 WebP, 10 KB), served as a static file. */
const HERO_PICTURE = '/art/silk-copper.webp';

type Pick = { kind: 'client'; client: HeroClient } | { kind: 'person'; name: string };
type Starting = { client: { id: string; name: string }; slot: AssessmentSlot; newCycle: boolean; keys: string[]; newPerson: boolean };

const fullName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim();
const clean = (s: string) => s.trim().replace(/\s+/g, ' ');

/**
 * "Run an assessment" (AS1, AS2, AS4): one box for a client or a new person's name, then Start. The suggestions list
 * clients (smart search) and always end with "New person: what you typed". Picking a client starts their next slot
 * like the client page (Initial, a retest, or Resume); a new person gets an Initial saved under their name. Start
 * stays dimmed until a name is picked or typed.
 */
export function RunHero({
  clients,
  library,
  templates,
  picture = false,
  copper = false,
  forms: allForms,
  formsFailed = false,
  onRetry,
}: {
  clients: HeroClient[];
  library: LibraryTest[];
  templates: AssessmentTemplate[];
  /**
   * The picture card instead of the copper gradient (Home, 2026-12-02 option B; mockup home-card-backgrounds): dark in
   * both themes, our own copper silk picture in the top band and top-right, a dark fade under the words. Training now
   * keeps the screen's one copper gradient (UI rules §2.10); this is Home's one picture.
   */
  picture?: boolean;
  /**
   * The redesigned Home's card (3 Dec 2026, head coach; compact 4 Dec): a plain copper-into-brown gradient (no picture,
   * no drawing), the line "Movement · Imbalances · Exercise recommendations", the picture card's box colours and Start
   * as the filled copper button. Start is always pressable here: with no name yet it puts the cursor in the box. The
   * hint line is left off the screen and stays the box's description for screen readers.
   */
  copper?: boolean;
  /**
   * Home's card (23 Dec 2026, MJ's drawing): given the workspace's forms, the card gets the Dynamic | Questionnaire switch,
   * the icon-tile heading, the form box and the arrow on Start. Questionnaire's Start is today's "Fill in myself" for the
   * name in the box. Left out (the Assessments page), the card is unchanged.
   */
  forms?: HomeCardForm[];
  /** The forms couldn't be read: the Questionnaire side says so and offers Retry instead of "No forms yet". */
  formsFailed?: boolean;
  onRetry?: () => void;
}) {
  const router = useRouter();
  const listId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [starting, setStarting] = useState<Starting | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setModeState] = useState<'dynamic' | 'questionnaire'>('dynamic');
  const lock = useRef(false);
  const dynamicTab = useRef<HTMLButtonElement>(null);
  const questionnaireTab = useRef<HTMLButtonElement>(null);
  // A form saved by a newer version can't be opened (Pinned forms disables it): never offered, never the default.
  const forms = useMemo(() => allForms?.filter((f) => f.outline !== null), [allForms]);
  const setMode = (m: 'dynamic' | 'questionnaire') => {
    setModeState(m);
    setError(null);
  };
  const onTabKey = (e: React.KeyboardEvent) => {
    const next = e.key === 'ArrowRight' || e.key === 'ArrowLeft' ? (mode === 'dynamic' ? 'questionnaire' : 'dynamic') : e.key === 'Home' ? 'dynamic' : e.key === 'End' ? 'questionnaire' : null;
    if (!next || busy) return;
    e.preventDefault();
    setMode(next);
    (next === 'dynamic' ? dynamicTab : questionnaireTab).current?.focus();
  };
  // The first form in the list is chosen when the card opens (a form that disappears falls back to the first again).
  const [formId, setFormId] = useState<string | null>(forms?.[0]?.id ?? null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const home = allForms !== undefined;
  const questionnaire = home && mode === 'questionnaire';
  const form = forms?.find((f) => f.id === formId) ?? forms?.[0] ?? null;

  const typed = clean(query);
  const matches = useMemo(() => (typed ? smartFilter(clients, typed, fullName).slice(0, 5) : []), [clients, typed]);
  const options: Pick[] = [...matches.map((client): Pick => ({ kind: 'client', client })), ...(typed ? [{ kind: 'person', name: typed } as Pick] : [])];
  const showList = open && typed.length > 0;

  function choose(p: Pick) {
    setError(null);
    setPicked(p);
    setQuery(p.kind === 'client' ? fullName(p.client) : p.name);
    setOpen(false);
  }

  /** What Start runs: the picked one, else the client whose name was typed exactly, else a new person. */
  function target(): Pick | null {
    if (picked && clean(picked.kind === 'client' ? fullName(picked.client) : picked.name) === typed) return picked;
    if (!typed) return null;
    const exact = clients.find((c) => fullName(c).toLowerCase() === typed.toLowerCase());
    return exact ? { kind: 'client', client: exact } : { kind: 'person', name: typed };
  }

  async function start() {
    const t = target();
    if (busy || lock.current) return;
    if (questionnaire && !form) return;
    if (!t) {
      // Only the copper card's Start can be pressed with no name: it puts the cursor in the box.
      inputRef.current?.focus();
      return;
    }
    if (questionnaire && form) {
      // Today's "Fill in myself": the form for a client or a new person, then its fill-in screen.
      lock.current = true;
      setBusy(true);
      setError(null);
      try {
        const r = await startFilledForm(form.id, t.kind === 'client' ? { clientId: t.client.id } : { personName: t.name });
        if (!r.ok) {
          setError(r.code);
          setBusy(false);
        } else {
          // The sides are locked while it starts (the tabs are disabled), so it opens from the side it was started on.
          router.push(`/assessments/forms/filled/${r.id}`);
        }
      } catch (e) {
        setError(failureCode(e, 'form_save_failed'));
        setBusy(false);
      } finally {
        lock.current = false;
      }
      return;
    }
    if (t.kind === 'person') {
      setStarting({ client: { id: 'new', name: t.name }, slot: 'initial', newCycle: true, keys: [], newPerson: true });
      return;
    }
    const c = t.client;
    if (c.next.kind === 'resume') {
      setBusy(true);
      router.push(`/clients/${c.id}/assessments/${c.next.assessmentId}`);
      return;
    }
    const { slot, newCycle } = c.next;
    setBusy(true);
    try {
      const keys = slot !== 'initial' && c.currentCycleId ? await retestDefaultKeys(c.currentCycleId) : [];
      setStarting({ client: { id: c.id, name: fullName(c) }, slot, newCycle, keys, newPerson: false });
    } finally {
      setBusy(false);
    }
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (options.length > 0) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % options.length : (i - 1 + options.length) % options.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = showList ? options[active] : undefined;
      if (o) choose(o);
      else void start();
    } else if (e.key === 'Escape' && showList) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const can = typed.length > 0;
  const noForms = questionnaire && !form;
  const failed = questionnaire && formsFailed;
  // Every form is one a newer version saved (no outline): it can't be opened, so "No forms yet" would be untrue.
  const cantOpen = !forms?.length && (allForms?.length ?? 0) > 0;
  const lead = !questionnaire
    ? 'Movement · Imbalances · Exercise recommendations'
    : failed
      ? ''
      : cantOpen
        ? "Can't open this form"
        : !forms?.length
      ? null
      : forms.length === 1
        ? 'Fill in this form with a client or someone new.'
        : 'Pick a form, then choose who it’s for.';
  return (
    <section
      className={cx(styles.hero, !home && picture && styles.heroPicture, !home && copper && styles.heroCopper, home && styles.heroHome)}
      aria-labelledby={`${listId}-title`}
      data-testid="run-hero"
    >
      {home ? (
        <>
          <div className={styles.homeSeg} role="tablist" aria-label="Assessment type">
            <button ref={dynamicTab} type="button" role="tab" aria-selected={mode === 'dynamic'} tabIndex={mode === 'dynamic' ? 0 : -1} disabled={busy} onKeyDown={onTabKey} onClick={() => setMode('dynamic')}>
              {ICON.dumbbell}Dynamic
            </button>
            <button ref={questionnaireTab} type="button" role="tab" aria-selected={mode === 'questionnaire'} tabIndex={mode === 'questionnaire' ? 0 : -1} disabled={busy} onKeyDown={onTabKey} onClick={() => setMode('questionnaire')}>
              {ICON.list}Questionnaire
            </button>
          </div>
          <div className={styles.homeHd}>
            <span className={styles.homeTile} aria-hidden="true">
              {ICON.list}
            </span>
            <span className={styles.homeVl} aria-hidden="true" />
            <div>
              <h2 id={`${listId}-title`} className={styles.homeTitle}>
                Run an Assessment
              </h2>
              <p className={styles.homeLead} data-testid="home-card-lead" aria-live="polite">
                {lead ?? (
                  <>
                    No forms yet. Add one in <Link href="/assessments/forms">Forms</Link>.
                  </>
                )}
              </p>
            </div>
          </div>
          {failed ? (
            <div className={styles.homeFail}>
              <ErrorText code="forms_load_failed" />
              <Button variant="secondary" size="compact" onClick={onRetry} phSafe>
                Retry
              </Button>
            </div>
          ) : null}
          {questionnaire && form && !failed ? (
            <div className={styles.homeFbox} data-testid="home-form-box">
              <span className={styles.homeLab}>Form</span>
              <span className={styles.homeDv} aria-hidden="true" />
              {(forms?.length ?? 0) > 1 ? (
                <>
                  <select aria-label="Form" value={form.id} onChange={(e) => {
                      setFormId(e.target.value);
                      setError(null);
                    }}>
                    {(forms ?? []).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <span className={styles.homeChev} aria-hidden="true">
                    {ICON.chev}
                  </span>
                </>
              ) : (
                <span className={styles.homeNm}>{form.name}</span>
              )}
            </div>
          ) : null}
        </>
      ) : null}
      {picture && !copper && !home ? (
        <span className={styles.heroArt} aria-hidden="true">
          {/* A static file (public/art/, no Worker CPU), the same for Light and Dark; the card's dark base shows while it
              loads. Decorative, so alt="". The source drawing is docs/design/art/silk-copper.svg. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed static file, no resizing needed */}
          <img className={styles.heroImg} src={HERO_PICTURE} alt="" width={800} height={520} decoding="async" data-testid="run-hero-picture" />
        </span>
      ) : null}
      {home ? null : (
        <h2 id={`${listId}-title`} className={styles.heroTitle}>
          Run an assessment
        </h2>
      )}
      {copper && !home ? <p className={styles.heroLead}>Movement · Imbalances · Exercise recommendations</p> : null}
      <div className={styles.heroRow}>
        <div className={styles.combo}>
          <SearchBox
            className={home ? styles.homeField : picture || copper ? styles.heroSearch : undefined}
            inputRef={inputRef}
            value={query}
            onChange={(v) => {
              setQuery(v);
              setError(null);
              setOpen(true);
              setActive(0);
            }}
            label="Client or new person's name"
            placeholder="Client or new person’s name"
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-describedby={hintId}
            aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onKeyDown={onKey}
            data-testid="run-hero-input"
          />
          {showList ? (
            <div className={styles.suggest} id={listId} role="listbox" aria-label="Who is it for?">
              {matches.length > 0 ? <p className={styles.suggestKicker} aria-hidden="true">Clients</p> : null}
              {options.map((o, i) => {
                const selected = picked !== null && (o.kind === 'client' ? picked.kind === 'client' && picked.client.id === o.client.id : picked.kind === 'person' && picked.name === o.name);
                return (
                  <div key={o.kind === 'client' ? o.client.id : 'new-person'}>
                    {o.kind === 'person' ? <p className={styles.suggestKicker} aria-hidden="true">Not in the app yet</p> : null}
                    <div
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      className={cx(styles.option, i === active && styles.optionActive)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(o)}
                      onMouseEnter={() => setActive(i)}
                    >
                      <span className={styles.avatar} aria-hidden="true">
                        {o.kind === 'client' ? initialsOf(o.client.firstName, o.client.lastName) : <PersonPlusIcon />}
                      </span>
                      <span className={styles.optionText}>
                        <span className={styles.optionName}>{o.kind === 'client' ? fullName(o.client) : `New person: “${o.name}”`}</span>
                        <span className={styles.optionMeta}>{o.kind === 'client' ? `Client · ${o.client.status}` : 'Saved under this name'}</span>
                      </span>
                      {selected ? <span className={styles.optionTick} aria-hidden="true">✓</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
        <Button
          variant="big"
          className={cx(styles.heroStart, !home && (picture || copper) && styles.heroStartPicture, home && styles.homeStart)}
          onClick={() => void start()}
          disabled={home ? noForms || failed : !can && !copper}
          disabledReason={home ? (failed ? errorMessage('forms_load_failed') : cantOpen ? "Can't open this form" : 'Add a form first') : copper ? undefined : 'Pick a client or type a name'}
          pending={busy}
          phSafe
          data-testid="run-hero-start"
        >
          {home ? (
            <>
              {ICON.clip}
              Start
              {ICON.arrow}
            </>
          ) : (
            <>
              <span className={styles.heroStartIcon}>{NAV_ICONS.assessments}</span>
              Start assessment
            </>
          )}
        </Button>
      </div>
      {error ? <ErrorText code={error} /> : null}
      <p id={hintId} className={copper || home ? styles.heroHintSr : styles.heroHint} data-ph-safe="">
        Pick a client, or type a name for someone not in the app yet.
      </p>
      {starting ? (
        <StartDialog
          client={starting.client}
          newPerson={starting.newPerson}
          slot={starting.slot}
          newCycle={starting.newCycle}
          library={library}
          templates={templates}
          defaultKeys={starting.keys}
          onClose={() => setStarting(null)}
        />
      ) : null}
    </section>
  );
}

const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
/** The drawing's icons (Home's card). */
const ICON = {
  dumbbell: (
    <svg {...svgProps}>
      <path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" />
    </svg>
  ),
  list: (
    <svg {...svgProps}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4h6v3H9zM9 12h6M9 16h6" />
    </svg>
  ),
  clip: (
    <svg {...svgProps}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4h6v3H9zM9 14l2 2 4-4" />
    </svg>
  ),
  arrow: (
    <svg {...svgProps}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  ),
  chev: (
    <svg {...svgProps}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  ),
};

function PersonPlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c.6-3.6 3.2-5.5 6.5-5.5 1.5 0 2.9.4 4 1.2M18 14v6M15 17h6" />
    </svg>
  );
}
