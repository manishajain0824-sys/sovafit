'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { draftDayName, leaveOuts, mealSwapChoice, swapMeal, type IsoDate, type MealSource, type SwapChoice } from '@caltracker/shared';
import { swapStep, type MealReads, type SovaMealDraft } from '@/lib/sova/meal';
import {
  assignFrom,
  cancelMealWords,
  checkLead,
  doneWords,
  endView,
  FIRST_MEAL_LEAD,
  flagWords,
  kcalWords,
  leaveThemOut,
  lowWords,
  nextCard,
  picked,
  staleMealLine,
  ticked,
  useInstead as putInstead,
  type MealCard,
} from '@/lib/sova/meal-cards';
import { clientNutritionLink, mealPlanLink, recipeLink } from '@/lib/sova/routes';
import type { PersonRow } from '@/lib/sova/skill-base';
import { AskRows, ChipButton, ChipRow, People, PickMore } from './chat-bits';
import { WarnIcon } from './icons';
import { MealConfirmCard } from './meal-confirm-card';
import { DAYS, DishSearch, MealDraftCard, MealPlanName, MealStartCard, MealSwapCard } from './meal-draft-card';
import { MealEndCard } from './meal-end-card';

import { Row } from './reply-blocks';
import base from './sova.module.css';
import styles from './workout.module.css';

// One step of "build and assign a meal plan" in the chat (drawing meal-v2): Sova's line and the card under it. Only the
// newest step takes taps; older ones switch off and say why. No tap asks the model, picking a client included.

export type MealActions = {
  /** Adds the coach's words (when there are any) and the next card. */
  go: (me: string | null, card: MealCard) => void;
  /** The same for a card that has to read something first. */
  run: (me: string | null, next: () => Promise<MealCard>) => void;
  update: (card: MealCard) => void;
  back: () => void;
  fill: (text: string) => void;
  sending: (on: boolean) => void;
  discard: (via: 'close' | 'new') => void;
  leave: () => void;
  clients: () => Promise<PersonRow[]>;
};

const first = (name: string) => name.split(' ')[0] || name;
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];
const newId = () => crypto.randomUUID();
const isWeeks = (row: string[]) => row.every((l) => /^\d+ weeks?$/.test(l));

function LowCard({ card, onBack, onNext }: { card: Extract<MealCard, { kind: 'low' }>; onBack: () => void; onNext: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <div className={`${base.hero} ${styles.hero}`} role="group" aria-label="Very low calories">
      <p className={base.lab}>Very low calories</p>
      <p className={base.warn}>
        <WarnIcon />
        {lowWords(card.draft, card.low)}
      </p>
      <label className={styles.tick}>
        <input type="checkbox" checked={on} onChange={() => setOn(!on)} />
        I’ve checked this is safe for {card.draft.clients.length === 1 ? 'this client' : 'these clients'}
      </label>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Change the plan
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!on} onClick={onNext}>
          Continue
        </button>
      </div>
      <p className={base.fine}>Confirm stays off until you tick.</p>
    </div>
  );
}

function ShortMeals({ card, reads, onUse }: { card: Extract<MealCard, { kind: 'short' }>; reads: MealReads; onUse: (s: MealSource) => void }) {
  const [searching, setSearching] = useState(false);
  const only = card.short[0]!.only;
  return (
    <>
      {searching ? <DishSearch draft={card.draft} reads={reads} clearOnly sub={(s) => `${s.kind === 'recipe' ? 'Your recipe' : `Food database, ${s.serving}`} · ${kcalWords(s.kcal)} kcal`} onPick={onUse} /> : null}
      <ChipRow>
        {only ? <ChipButton label="Use it" onClick={() => onUse(only)} /> : null}
        {searching ? null : <ChipButton label="Search foods and recipes" onClick={() => setSearching(true)} />}
      </ChipRow>
    </>
  );
}

/** Sova's line above a card, or null where the card says it all. Its numbers and names come from the card's own data. */
function lead(card: MealCard, today: IsoDate): ReactNode {
  switch (card.kind) {
    case 'ask':
      return card.question;
    case 'which':
      return `${COUNT[card.people.length] ?? card.people.length} clients are called ${card.typed}. Which one?`;
    case 'nobody':
      return card.typed ? `I can’t find a client called ${card.typed}. Pick from your clients.` : 'Who is this plan for?';
    case 'clients':
      return card.people.length ? 'Who is it for?' : 'There are no clients I can use here.';
    case 'norecipes':
      return 'You have no recipes that fit yet.';
    case 'draft':
      return card.lead;
    case 'swap': {
      const { place, choices, draft } = card;
      const where = `${DAYS[place.day - 1]}${draft.plan.cycleWeeks > 1 ? ` (week ${place.week})` : ''}`;
      const without = card.without.length ? ` without ${leaveOuts(card.without).map((l) => l.label).join(', ')}` : '';
      return choices.length ? `${COUNT[choices.length]}${without} for ${where} only:` : `No other ${place.slot.toLowerCase()}${without} fits ${where}. You can search for one.`;
    }
    case 'check':
      return checkLead(card.flags);
    case 'short': {
      const { slot, only } = card.short[0]!;
      return only ? `Only 1 ${slot.toLowerCase()} fits now: ${only.name}.` : `No ${slot.toLowerCase()} fits now.`;
    }
    case 'start':
      return 'When should it start, and for how long?';
    case 'confirm':
      return card.notice || 'Check it, then press Confirm.';
    case 'end':
      return endView(card.client, card.runs, today) ? 'Check it, then press Confirm.' : `${first(card.client.name)} has no meal plan to end.`;
    case 'more':
      return 'Who else should get it?';
    case 'cancelled':
      return cancelMealWords(card.draft);
    case 'done':
      return (
        <>
          <span className={styles.ok}>✓</span> {doneWords(card.draft, card.start)}
        </>
      );
    case 'ended':
      return (
        <>
          <span className={styles.ok}>✓</span> {card.run.startsOn <= today ? `${first(card.client.name)}’s meal plan “${card.run.name}” ends today.` : `“${card.run.name}” will not start for ${first(card.client.name)}.`}
        </>
      );
    case 'low':
    case 'leave':
      return null;
  }
}

/** "4 weeks from Monday", or the date when it is more than a week away. */
const startWords = (start: IsoDate, weeks: number, today: IsoDate): string => {
  const near = (Date.parse(start) - Date.parse(today)) / 86_400_000 < 7;
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} from ${near ? draftDayName(start).split(' ')[0]! : draftDayName(start)}`;
};

export function MealTurn({
  card,
  next,
  live,
  busy,
  today,
  workspaceId,
  reads,
  actions,
}: {
  card: MealCard;
  /** The card that took this one's place. */
  next: MealCard | undefined;
  live: boolean;
  /** A question or a tap is being worked on: taps wait. */
  busy: boolean;
  today: IsoDate;
  workspaceId: string;
  reads: MealReads;
  actions: MealActions;
}) {
  const { go, run, update, back, fill } = actions;
  const stale = live ? '' : staleMealLine(card, next);
  const kept = next?.kind === 'leave';
  const toDraft = (me: string | null, draft: SovaMealDraft, words = FIRST_MEAL_LEAD) => go(me, { kind: 'draft', draft, lead: words });

  let inside: ReactNode;
  let own = true;
  switch (card.kind) {
    case 'draft':
      inside = (
        <MealDraftCard
          card={card}
          live={live || kept}
          inert={busy || !live}
          stale={stale}
          onMeal={(i) => run(`Change ${DAYS[i.day - 1]}’s ${i.slot.toLowerCase()}`, async () => swapStep(card.draft, { week: i.week, day: i.day, slot: i.slot }, await reads.recipes()) as MealCard)}
          onChange={() => fill('')}
          onAssign={() => run('Looks good, assign it', () => assignFrom(card.draft, reads, today, newId))}
          onLeave={actions.leave}
        />
      );
      break;
    case 'swap': {
      const { week, day, slot } = card.place;
      const meals = `${DAYS[day - 1]}’s ${slot.toLowerCase()}`;
      const pick = (c: SwapChoice) =>
        go(c.source.name, { kind: 'draft', draft: { ...card.draft, plan: swapMeal(card.draft.plan, card.place, mealSwapChoice(card.draft.plan, card.place, c.source)), revised: true }, lead: `Done. ${meals} is now ${c.source.name}.`, at: { week, day } });
      inside = <MealSwapCard card={card} live={live || kept} inert={busy || !live} stale={stale} reads={reads} onPick={(_, c) => pick(c)} onKeep={(name) => go(`Keep ${name}`, { kind: 'draft', draft: card.draft, lead: `Kept. ${meals} is still ${name}.`, at: { week, day } })} />;
      break;
    }
    case 'start':
      inside = (
        <MealStartCard
          draft={card.draft}
          live={live || kept}
          inert={busy || !live}
          stale={stale}
          today={today}
          onBack={back}
          onNext={(start, weeks) => go(startWords(start, weeks, today), nextCard({ ...card.draft, start, weeks }, today, 'start', newId))}
        />
      );
      break;
    case 'confirm':
      inside = (
        <MealConfirmCard
          card={card}
          live={live}
          inert={busy}
          kept={kept}
          stale={stale}
          workspaceId={workspaceId}
          today={today}
          onSending={actions.sending}
          onDraft={(draft) => update({ ...card, draft })}
          onDone={(draft) => go(null, { kind: 'done', draft, start: card.start, weeks: card.weeks })}
          onChanged={(draft, names) =>
            run(null, () => assignFrom(draft, reads, today, newId, 'start', `Nothing was assigned yet: something changed for ${names.join(' and ') || 'this client'} since this card was made. Check it again, then press Confirm.`))
          }
          onCancel={() => go('Cancel', { kind: 'cancelled', draft: card.draft })}
          onPickStart={() => go('Pick another start', { kind: 'start', draft: card.draft })}
        />
      );
      break;
    case 'end':
      inside = (
        <MealEndCard
          card={card}
          live={live || kept}
          inert={busy || !live}
          stale={stale}
          workspaceId={workspaceId}
          today={today}
          onSending={actions.sending}
          onDone={() => go(null, { kind: 'ended', client: card.client, run: endView(card.client, card.runs, today)!.run })}
          onCancel={() => go('Cancel', { kind: 'cancelled', draft: null })}
        />
      );
      break;
    default:
      own = false;
      inside = other();
  }

  function other(): ReactNode {
    switch (card.kind) {
      case 'ask':
        return <AskRows rows={card.rows} label={(row) => (isWeeks(row) ? 'Repeats every' : null)} fill={fill} />;
      case 'which':
      case 'clients': {
        const { then, people } = card;
        return (
          <div className={card.kind === 'clients' ? `${styles.plain} ${styles.list}` : styles.plain}>
            <People people={people} onPick={(c) => run(c.name, () => picked(c, then, reads, today))} />
          </div>
        );
      }
      case 'nobody': {
        const { then } = card;
        return (
          <ChipRow>
            <ChipButton label="Show my clients" onClick={() => run('Show my clients', async () => ({ kind: 'clients', people: await actions.clients(), then }))} />
          </ChipRow>
        );
      }
      case 'norecipes':
        return (
          <ChipRow>
            <Link href="/nutrition/recipes" className={`${base.pill} ${styles.chip} ${styles.linkChip}`} onClick={actions.leave}>
              Open recipes
            </Link>
            <ChipButton label="Search the food database" onClick={() => fill('Build it from the food database with ')} />
          </ChipRow>
        );
      case 'check': {
        const recipe = card.flags.find((f) => f.source.kind === 'recipe');
        const href = recipe ? recipeLink(recipe.source.id) : null;
        return (
          <>
            <div className={`${base.hero} ${styles.hero}`} role="group" aria-label="Check before using">
              <p className={base.lab}>Check before using</p>
              {card.flags.map((f) => (
                <div key={`${f.source.kind}${f.source.id}`} className={base.row}>
                  <span className={base.grow}>
                    <b>{f.source.name}</b>
                    <small>{flagWords(f)}</small>
                  </span>
                </div>
              ))}
            </div>
            <ChipRow>
              <ChipButton label="Leave them out" onClick={() => run('Leave them out', async () => leaveThemOut(card.draft, await reads.recipes()))} />
              {href ? (
                <Link href={href} className={`${base.pill} ${styles.chip} ${styles.linkChip}`} onClick={actions.leave}>
                  Open the recipe
                </Link>
              ) : null}
              <ChipButton label="Check again" onClick={() => run('Check again', () => assignFrom(card.draft, reads, today, newId))} />
            </ChipRow>
          </>
        );
      }
      case 'short':
        return <ShortMeals card={card} reads={reads} onUse={(s) => run(`Use ${s.name}`, async () => putInstead(card.draft, card.short[0]!.slot, s, await reads.recipes()))} />;
      case 'low':
        return <LowCard card={card} onBack={() => toDraft('Change the plan', card.draft)} onNext={() => go(null, nextCard(ticked(card.draft, card.low), today, 'start', newId))} />;
      case 'more':
        return (
          <div className={`${base.hero} ${styles.hero}`}>
            <PickMore people={card.people} next="Pick a start" onBack={back} onNext={(clients) => run(clients.map((c) => first(c.name)).join(', '), () => assignFrom({ ...card.draft, clients }, reads, today, newId))} />
          </div>
        );
      case 'cancelled': {
        const { draft } = card;
        return draft ? (
          <ChipRow>
            <ChipButton label="Show the draft again" onClick={() => toDraft('Show the draft again', draft)} />
          </ChipRow>
        ) : null;
      }
      case 'done': {
        const href = mealPlanLink(card.draft.id);
        const { clients } = card.draft;
        return (
          <>
            {href ? <Row href={href} title={card.draft.plan.name} sub="Open the plan" onClick={actions.leave} /> : null}
            {clients.slice(0, 3).map((c) => {
              const to = clientNutritionLink(c.id);
              return to ? <Row key={c.id} href={to} title={`${first(c.name)}’s nutrition`} sub="See the week" onClick={actions.leave} /> : null;
            })}
            <ChipRow>
              <ChipButton
                label="Give it to more clients"
                onClick={() => run('Give it to more clients', async () => ({ kind: 'more', draft: card.draft, people: (await actions.clients()).map((p) => p.client).filter((c) => !clients.some((x) => x.id === c.id)) }))}
              />
            </ChipRow>
          </>
        );
      }
      case 'ended': {
        const to = clientNutritionLink(card.client.id);
        return to ? <Row href={to} title={`${first(card.client.name)}’s nutrition`} sub="See the week" onClick={actions.leave} /> : null;
      }
      case 'leave':
        return (
          <>
            <div className={`${base.hero} ${styles.hero}`}>
              <p className={base.lab}>Draft meal plan · not saved</p>
              <MealPlanName draft={card.draft} />
            </div>
            <div className={`${base.hero} ${styles.hero}`} role="group" aria-label="Discard this draft?">
              <p className={base.lab}>Discard this draft?</p>
              <p className={base.fine}>It isn’t saved to your meal plans. This chat keeps it if you keep editing.</p>
              <div className={`${base.btns} ${styles.btns}`}>
                <button type="button" className={`${base.btn} ${base.sec}`} onClick={back}>
                  Keep editing
                </button>
                <button type="button" className={`${base.btn} ${base.pri}`} onClick={() => actions.discard(card.via)}>
                  Discard
                </button>
              </div>
            </div>
          </>
        );
      default:
        return null;
    }
  }

  const line = lead(card, today);
  return (
    <>
      {line ? <p>{line}</p> : null}
      {own ? (
        inside
      ) : (
        // Older chips and rows are switched off; what the coach picked stays filled in.
        <fieldset className={`${styles.plain} ${live ? '' : styles.stale}`} disabled={!live || (busy && card.kind !== 'leave')}>
          {inside}
        </fieldset>
      )}
      {!own && !live && next && card.kind !== 'cancelled' && card.kind !== 'ended' ? <p className={base.read}>{card.kind === 'done' ? 'Continued below' : stale}</p> : null}
    </>
  );
}
