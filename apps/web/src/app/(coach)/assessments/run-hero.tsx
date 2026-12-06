'use client';

import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';
import { smartFilter, type AssessmentSlot, type NextAssessment } from '@caltracker/shared';
import { Button, ErrorText, SearchBox } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { initialsOf } from '@/components/forms/client-pick';
import { NAV_ICONS } from '../nav-icons';
import type { AssessmentTemplate, LibraryTest } from '../clients/[clientId]/assessments/load';
import { StartDialog } from '../clients/[clientId]/assessments/start-dialog';
import { retestDefaultKeys } from './actions';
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

  const typed = clean(query);
  const matches = useMemo(() => (typed ? smartFilter(clients, typed, fullName).slice(0, 5) : []), [clients, typed]);
  const options: Pick[] = [...matches.map((client): Pick => ({ kind: 'client', client })), ...(typed ? [{ kind: 'person', name: typed } as Pick] : [])];
  const showList = open && typed.length > 0;

  function choose(p: Pick) {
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
    if (busy) return;
    if (!t) {
      // Only the copper card's Start can be pressed with no name: it puts the cursor in the box.
      inputRef.current?.focus();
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
  return (
    <section className={cx(styles.hero, picture && styles.heroPicture, copper && styles.heroCopper)} aria-labelledby={`${listId}-title`} data-testid="run-hero">
      {picture && !copper ? (
        <span className={styles.heroArt} aria-hidden="true">
          {/* A static file (public/art/, no Worker CPU), the same for Light and Dark; the card's dark base shows while it
              loads. Decorative, so alt="". The source drawing is docs/design/art/silk-copper.svg. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed static file, no resizing needed */}
          <img className={styles.heroImg} src={HERO_PICTURE} alt="" width={800} height={520} decoding="async" data-testid="run-hero-picture" />
        </span>
      ) : null}
      <h2 id={`${listId}-title`} className={styles.heroTitle}>
        Run an assessment
      </h2>
      {copper ? <p className={styles.heroLead}>Movement · Imbalances · Exercise recommendations</p> : null}
      <div className={styles.heroRow}>
        <div className={styles.combo}>
          <SearchBox
            className={picture || copper ? styles.heroSearch : undefined}
            inputRef={inputRef}
            value={query}
            onChange={(v) => {
              setQuery(v);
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
          className={cx(styles.heroStart, (picture || copper) && styles.heroStartPicture)}
          onClick={() => void start()}
          disabled={!can && !copper}
          disabledReason={copper ? undefined : 'Pick a client or type a name'}
          pending={busy}
          phSafe
          data-testid="run-hero-start"
        >
          <span className={styles.heroStartIcon}>{NAV_ICONS.assessments}</span>
          Start assessment
        </Button>
      </div>
      <p id={hintId} className={copper ? styles.heroHintSr : styles.heroHint} data-ph-safe="">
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

function PersonPlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c.6-3.6 3.2-5.5 6.5-5.5 1.5 0 2.9.4 4 1.2M18 14v6M15 17h6" />
    </svg>
  );
}
