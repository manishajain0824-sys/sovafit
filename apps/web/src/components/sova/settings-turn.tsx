'use client';

import { useState, type ReactNode } from 'react';
import { addDays, doneSwitch, TEMP_GOAL_MAX_DAYS, type IsoDate } from '@caltracker/shared';
import { clientNutritionLink, clientSettingsLink } from '@/lib/sova/routes';
import { isSwitch, readSettings, readSwitch, type NutritionWish, type SettingsReads, type SettingsWish } from '@/lib/sova/settings';
import { datesProblem, doneSettings, nextWeek, staleSettingsLine, type SettingsChatCard } from '@/lib/sova/settings-cards';
import type { PersonRow } from '@/lib/sova/skill-base';
import { AskRows, ChipButton, ChipRow, People } from './chat-bits';
import meal from './meal.module.css';
import { Row } from './reply-blocks';
import { SettingsConfirmCard } from './settings-confirm-card';
import { SwitchConfirmCard } from './switch-confirm-card';
import own from './settings.module.css';
import base from './sova.module.css';
import styles from './workout.module.css';

// One step of "change a setting by chat" (drawings settings-v2 and swapunits-v1): Sova's line and the card under it. Only the newest step
// takes taps, and no tap asks the model: a picked client, other dates and "Show it again" read the client here.

export type SettingsActions = {
  /** Adds the coach's words (when there are any) and the next card. */
  go: (me: string | null, card: SettingsChatCard) => void;
  /** The same for a card that has to read something first. */
  run: (me: string | null, next: () => Promise<SettingsChatCard>, error?: string) => void;
  fill: (text: string) => void;
  sending: (on: boolean) => void;
  leave: () => void;
  clients: () => Promise<PersonRow[]>;
};

const first = (name: string) => name.split(' ')[0] || name;
const SWITCH_ERROR = 'Couldn’t read the settings. Nothing changed. Try that again.';
const errorFor = (ask: SettingsWish) => (isSwitch(ask) ? SWITCH_ERROR : undefined);
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];

function lead(card: SettingsChatCard): ReactNode {
  switch (card.kind) {
    case 'card':
      return card.lead;
    case 'switch':
      return null;
    case 'stop':
    case 'no':
    case 'pick':
      return card.say;
    case 'ask':
      return card.question;
    case 'which':
      return `${COUNT[card.people.length] ?? card.people.length} clients are called ${card.typed}. Which one?`;
    case 'nobody':
      return `I can’t find a client called ${card.typed}. Pick from your clients.`;
    case 'clients':
      return card.people.length ? 'Who is it for?' : 'There are no clients I can use here.';
    case 'cancelled':
      return 'Cancelled. Nothing changed.';
    case 'done':
      return (
        <>
          <span className={styles.ok}>✓</span> {doneSettings(card.client, card.card)}
        </>
      );
    case 'switched':
      return doneSwitch(card.card, card.ticked);
  }
}

/** Dates that have passed: next week, or two days of the coach's own. */
function OtherDates({ ask, today, onPick }: { ask: NutritionWish; today: IsoDate; onPick: (me: string, ask: NutritionWish) => void }) {
  const [picking, setPicking] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const problem = datesProblem(start, end, today);
  return (
    <>
      <ChipRow>
        <ChipButton label="Next week" onClick={() => onPick('Next week', nextWeek(ask, today))} />
        {ask.kind === 'temporary' ? <ChipButton label="Pick dates" on={picking} onClick={() => setPicking(!picking)} /> : null}
      </ChipRow>
      {picking && ask.kind === 'temporary' ? (
        <>
          <div className={own.dates}>
            <label className={base.lab}>
              First day
              <input className={meal.field} type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className={base.lab}>
              Last day
              <input className={meal.field} type="date" min={start || today} max={start ? addDays(start, TEMP_GOAL_MAX_DAYS - 1) : undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {start && end && problem ? <p className={base.fine}>{problem}</p> : null}
          <div className={base.btns}>
            <button type="button" className={`${base.btn} ${base.pri}`} disabled={problem !== null} onClick={() => onPick('Use these dates', { ...ask, start, end })}>
              Use these dates
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

export function SettingsTurn({
  card,
  next,
  live,
  busy,
  workspaceId,
  reads,
  actions,
}: {
  card: SettingsChatCard;
  /** The card that took this one's place. */
  next: SettingsChatCard | undefined;
  live: boolean;
  /** A question or a tap is being worked on: taps wait. */
  busy: boolean;
  workspaceId: string;
  reads: SettingsReads;
  actions: SettingsActions;
}) {
  const { go, run, fill } = actions;
  const line = lead(card);
  const nutrition = (clientId: string, name: string) => {
    const to = clientNutritionLink(clientId);
    return to ? <Row href={to} title={`${first(name)}’s nutrition`} sub="Open the page" onClick={actions.leave} /> : null;
  };

  function inside(): ReactNode {
    switch (card.kind) {
      case 'ask':
        return <AskRows rows={card.rows} fill={fill} />;
      case 'which':
      case 'clients': {
        const { ask, people } = card;
        return (
          <div className={card.kind === 'clients' ? `${styles.plain} ${styles.list}` : styles.plain}>
            <People people={people} onPick={(c) => run(c.name, () => readSettings(reads, c, ask), errorFor(ask))} />
          </div>
        );
      }
      case 'nobody': {
        const { ask } = card;
        return (
          <ChipRow>
            <ChipButton label="Show my clients" onClick={() => run('Show my clients', async () => ({ kind: 'clients', people: await actions.clients(), ask }), errorFor(ask))} />
          </ChipRow>
        );
      }
      case 'no':
        return card.row ? <Row href={card.row.href} title={card.row.title} sub={card.row.sub} onClick={actions.leave} /> : null;
      case 'stop': {
        const { client, ask } = card;
        if (card.why === 'past') return <OtherDates ask={ask} today={card.today} onPick={(me, wish) => run(me, () => readSettings(reads, client, wish))} />;
        return nutrition(client.id, client.name);
      }
      case 'cancelled': {
        const { client, ask } = card;
        return (
          <ChipRow>
            <ChipButton label="Show it again" onClick={() => run('Show it again', () => readSettings(reads, client, ask), errorFor(ask))} />
          </ChipRow>
        );
      }
      case 'pick':
        return card.chips.length ? (
          <ChipRow>
            {card.chips.map((c) => (
              <ChipButton key={c.label} label={c.label} onClick={() => run(c.label, () => readSwitch(reads, null, c.ask), SWITCH_ERROR)} />
            ))}
          </ChipRow>
        ) : null;
      case 'switched': {
        const to = card.client && clientSettingsLink(card.client.id);
        return card.client && to ? <Row href={to} title={`${first(card.client.name)}’s settings`} sub="Open the page" onClick={actions.leave} /> : null;
      }
      case 'done':
        return nutrition(card.client.id, card.client.name);
      default:
        return null;
    }
  }

  const link = card.kind === 'no' || card.kind === 'done' || card.kind === 'switched' || (card.kind === 'stop' && card.why !== 'past');

  return (
    <>
      {line ? <p>{line}</p> : null}
      {card.kind === 'card' ? (
        <SettingsConfirmCard
          client={card.client}
          card={card.card}
          live={live}
          inert={busy}
          stale={staleSettingsLine(next)}
          workspaceId={workspaceId}
          onSending={actions.sending}
          onDone={() => go(null, { kind: 'done', client: card.client, card: card.card })}
          onChanged={() => run(null, () => readSettings(reads, card.client, card.card.ask, card.card))}
          onCancel={() => go('Cancel', { kind: 'cancelled', client: card.client, ask: card.card.ask })}
        />
      ) : card.kind === 'switch' ? (
        <SwitchConfirmCard
          client={card.client}
          card={card.card}
          live={live}
          inert={busy}
          stale={staleSettingsLine(next)}
          workspaceId={workspaceId}
          onSending={actions.sending}
          onDone={(ticked) => go(null, { kind: 'switched', client: card.client, card: card.card, ticked })}
          onChanged={() => run(null, () => readSwitch(reads, card.client, card.card.ask, card.card), SWITCH_ERROR)}
          onKeep={(label, ask) => run(label, () => readSwitch(reads, null, ask), SWITCH_ERROR)}
          onCancel={() => go('Cancel', { kind: 'cancelled', client: card.client, ask: card.card.ask })}
        />
      ) : link ? (
        // A link to a page changes nothing: it stays live in older replies.
        inside()
      ) : card.kind === 'ask' || inside() ? (
        // Older chips and rows are switched off; what the coach picked stays filled in.
        <fieldset className={`${styles.plain} ${live ? '' : styles.stale}`} disabled={!live || busy}>
          {inside()}
        </fieldset>
      ) : null}
    </>
  );
}
