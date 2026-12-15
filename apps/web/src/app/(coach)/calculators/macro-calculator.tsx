'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ACTIVITY_LEVELS,
  BMR_METHOD_NAMES,
  CALC_LIMITS,
  KG_PER_LB,
  MACRO_GRAM_KEYS,
  MACRO_PRESETS,
  calculateMacros,
  ratePercentOfWeight,
  safeRateLb,
  suggestionNotes,
  cmToFeetInches,
  feetInchesToCm,
  checkNumber,
  goalRateOptions,
  goalWarnings,
  groupNumber,
  lbRange,
  macroRanges,
  percentsFromGrams,
  setGoalCalories,
  setMacroGrams,
  setMacroPercent,
  weightInKg,
  type ActivityLevel,
  type GoalDirection,
  type MacroGramKey,
  type MacroPreset,
  type NutritionGoal,
  type Sex,
  type Units,
} from '@caltracker/shared';
import { Button, Chip, ErrorText, TextAreaField, type FieldError } from '@/components/ui';
import { Segmented } from '@/components/flags/segmented';
import { ClientCombobox, clientName, type ComboClient } from '@/components/client-combobox/client-combobox';
import { failureCode } from '@/lib/action-errors';
import { useHydrated } from '@/lib/use-hydrated';
import type { MacroPrefill } from '@/lib/nutrition';
import { NumberBox, PillSelect, oneDecimal, valueOf, waitingLine, type NumberRule } from './fields';
import { loadClientMacroPrefill, saveMacroCalculation } from './macro-actions';
import type { ClientList } from './save-to-client';
import styles from './macro-calculator.module.css';
import calc from './calculators.module.css';

const SEX_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
] as const;
const DIRECTION_OPTIONS = [
  { value: 'lose', label: 'Lose' },
  { value: 'maintain', label: 'Maintain' },
  { value: 'gain', label: 'Gain' },
] as const;
const RATE_OPTIONS = goalRateOptions().map((r) => ({ value: String(r), label: `${r} lb / week` }));
const MACRO_NAMES: Record<MacroGramKey, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const FILL = 'Fill in weight, sex, and body fat % (or height and age) to see the results.';

const leanRule = (unit: Units): NumberRule => ({ what: 'Lean mass', ...(unit === 'kg' ? CALC_LIMITS.leanMassKg : lbRange(CALC_LIMITS.leanMassKg)), unit, required: false });
const weightRule = (unit: Units): NumberRule => ({ what: 'Weight', ...(unit === 'kg' ? CALC_LIMITS.weightKg : lbRange(CALC_LIMITS.weightKg)), unit });
const RULES = {
  bodyFat: { what: 'Body fat', ...CALC_LIMITS.bodyFatPct, unit: '%', required: false },
  height: { what: 'Height', ...CALC_LIMITS.heightCm, unit: 'cm', required: false },
  age: { what: 'Age', ...CALC_LIMITS.age, unit: 'years', required: false, whole: true },
} satisfies Record<string, NumberRule>;

const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const text1 = (n: number | null) => (n === null ? '' : oneDecimal(n).replace(/\.0$/, ''));
/** Centimetres as the ft and in boxes' text. */
function toFeetInches(cm: number | null): { ft: string; inch: string } {
  if (cm === null) return { ft: '', inch: '' };
  const fi = cmToFeetInches(cm);
  return { ft: String(fi.ft), inch: text1(fi.inch) };
}
const FEET_RULE: NumberRule = { what: 'Height (ft)', min: 3, max: 8, unit: 'ft', required: false, whole: true };
const INCH_RULE: NumberRule = { what: 'Height (in)', min: 0, max: 11.9, unit: 'in', required: false };

/**
 * Library › Calculators › Macro calculator (N1). Pick a client and the boxes fill in from their newest InBody scan and
 * last calculation; the method is Katch-McArdle when body fat (or lean mass) is known, else Mifflin-St Jeor. Every
 * result can be typed over (grams and % are linked, 4 / 4 / 9 kcal per gram). Save as draft keeps the calculation;
 * Save & send also makes it the client's active goal (they get a push; the old goal stays in history).
 */
export function MacroCalculator({ units, clientList, initialClientId = null }: { units: Units; clientList: ClientList; initialClientId?: string | null }) {
  const hydrated = useHydrated();
  // Recalculate on a client's Nutrition tab opens this with ?client=<id>.
  const [client, setClient] = useState<ComboClient | null>(() => (clientList.ok ? (clientList.clients.find((c) => c.id === initialClientId) ?? null) : null));
  const [prefill, setPrefill] = useState<MacroPrefill | null>(null);
  const [prefillError, setPrefillError] = useState<FieldError | null>(null);
  const [weight, setWeight] = useState('');
  const [bodyFat, setBodyFat] = useState('');
  const [lean, setLean] = useState('');
  // Height: centimetres for kg coaches, feet + inches for lb coaches; stored in cm either way.
  const [height, setHeight] = useState('');
  const [feet, setFeet] = useState('');
  const [inches, setInches] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Sex | ''>('');
  const [activity, setActivity] = useState<ActivityLevel>('moderate');
  const [direction, setDirection] = useState<GoalDirection>('lose');
  const [rate, setRate] = useState(1);
  const [preset, setPreset] = useState<MacroPreset>('balanced');
  const [edited, setEdited] = useState<NutritionGoal | null>(null);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<'draft' | 'send' | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [saved, setSaved] = useState<{ sent: boolean; client: ComboClient } | null>(null);
  const touch = (name: string) => setTouched((t) => (t.has(name) ? t : new Set(t).add(name)));

  // A picked client's numbers fill the boxes (the coach can type over any of them).
  useEffect(() => {
    if (!client) return;
    let alive = true;
    void loadClientMacroPrefill(client.id).then(
      (r) => {
        if (!alive) return;
        if (!r.ok) {
          setPrefillError({ code: r.code });
          return;
        }
        const p = r.prefill;
        setPrefill(p);
        const kg = p.scan?.weightKg ?? null;
        setWeight(kg === null ? '' : text1(units === 'lb' ? kg / KG_PER_LB : kg));
        setBodyFat(text1(p.scan?.bodyFatPct ?? null));
        const lbm = p.scan?.bodyFatPct == null ? (p.scan?.leanMassKg ?? null) : null;
        setLean(lbm === null ? '' : text1(units === 'lb' ? lbm / KG_PER_LB : lbm));
        const cm = p.scan?.heightCm ?? p.last?.heightCm ?? null;
        setHeight(text1(cm));
        const fi = toFeetInches(cm);
        setFeet(fi.ft);
        setInches(fi.inch);
        setAge(p.last?.age == null ? '' : String(p.last.age));
        setSex(p.last?.sex ?? '');
        if (p.last) {
          setActivity(p.last.activity);
          setDirection(p.last.direction);
          if (p.last.rateLbPerWeek > 0) setRate(p.last.rateLbPerWeek);
          setPreset(p.last.preset === 'custom' ? 'balanced' : p.last.preset);
        }
        setEdited(null);
      },
      (e: unknown) => alive && setPrefillError({ code: failureCode(e, 'macro_prefill_failed') }),
    );
    return () => {
      alive = false;
    };
  }, [client, units]);

  const invalid: string[] = [];
  const read = (t: string, rule: NumberRule) => {
    const c = checkNumber(t, rule);
    if (!c.ok && t.trim() !== '') invalid.push(rule.what);
    return valueOf(c);
  };
  const weightV = read(weight, weightRule(units));
  const weightKg = weightV === null ? null : weightInKg(weightV, units, CALC_LIMITS.weightKg);
  const bodyFatV = read(bodyFat, RULES.bodyFat);
  const leanTyped = bodyFatV === null ? read(lean, leanRule(units)) : null;
  const leanV = leanTyped === null ? null : weightInKg(leanTyped, units, CALC_LIMITS.leanMassKg);
  const feetV = units === 'lb' ? read(feet, FEET_RULE) : null;
  const inchV = units === 'lb' ? read(inches, INCH_RULE) : null;
  const imperialCm = feetV === null ? null : feetInchesToCm(feetV, inchV ?? 0);
  if (units === 'lb' && imperialCm !== null && (imperialCm < CALC_LIMITS.heightCm.min || imperialCm > CALC_LIMITS.heightCm.max)) invalid.push('Height');
  const heightV = units === 'lb' ? (imperialCm !== null && !invalid.includes('Height') ? imperialCm : null) : read(height, RULES.height);
  const ageV = read(age, RULES.age);
  const result =
    weightKg !== null && sex !== '' && invalid.length === 0
      ? calculateMacros({ weightKg, bodyFatPct: bodyFatV, leanMassKg: leanV, heightCm: heightV, age: ageV, sex, activity, direction, rateLbPerWeek: rate, preset })
      : null;
  const calculated: NutritionGoal | null = result ? { calories: result.calories, ...result.grams } : null;
  const goal = edited ?? calculated;
  const percents = goal ? percentsFromGrams(goal) : null;
  const warnings = result && goal && sex !== '' && weightKg !== null ? goalWarnings({ calories: goal.calories, bmr: result.bmr, sex, weightKg, direction, rateLbPerWeek: result.rateLbPerWeek }) : [];
  const ranges = goal && weightKg !== null ? macroRanges(goal.calories, weightKg) : null;
  const shownPreset: MacroPreset = edited ? 'custom' : preset;

  const editGoal = (next: NutritionGoal) => {
    setEdited(next);
    setSaved(null);
  };

  async function save(send: boolean) {
    setError(null);
    setSaved(null);
    if (!client) {
      setError({ code: 'calc_client_required' });
      return;
    }
    if (!result || !goal || weightKg === null || sex === '') return;
    setPending(send ? 'send' : 'draft');
    try {
      const outcome = await saveMacroCalculation({
        clientId: client.id,
        send,
        note,
        calc: {
          method: result.method,
          sex,
          age: ageV,
          heightCm: heightV,
          weightKg,
          bodyFatPct: bodyFatV,
          leanMassKg: result.leanMassKg,
          measurementId: prefill?.scan?.id ?? null,
          activity,
          direction,
          rateLbPerWeek: result.rateLbPerWeek,
          preset: shownPreset,
          bmr: result.bmr,
          tdee: result.tdee,
          calories: result.calories,
          ...result.grams,
          minimum: result.minimum,
        },
        goal,
      });
      if (outcome.ok) {
        setSaved({ sent: send, client });
        if (send) setNote('');
      } else setError({ code: outcome.code });
    } catch (e) {
      setError({ code: failureCode(e, 'macro_calc_save_failed') });
    } finally {
      setPending(null);
    }
  }

  const clients = clientList.ok ? clientList.clients : [];
  const reason = !client ? 'Pick a client first.' : !result ? waitingLine(invalid, FILL) : null;

  return (
    <div className={styles.wrap} data-hydrated={hydrated ? '' : undefined}>
      <section className={styles.clientBar} aria-label="Client">
        {!clientList.ok ? (
          <ErrorText code="calc_clients_load_failed" />
        ) : clients.length === 0 ? (
          <p className={calc.muted} data-ph-safe="">
            No clients to calculate for yet. Invite one from Clients.
          </p>
        ) : (
          <ClientCombobox
            clients={clients}
            label="Client"
            placeholder="Pick a client"
            committed={client ? clientName(client) : ''}
            onPick={(c) => {
              setClient(c);
              setPrefill(null);
              setPrefillError(null);
              setSaved(null);
              setError(null);
            }}
            onClear={() => {
              setClient(null);
              setPrefill(null);
            }}
            clearLabel="Clear client"
            dropdown={{ prefix: 'Client:' }}
            className={styles.picker}
          />
        )}
        <div className={styles.chips}>
          {prefill?.active ? (
            <Chip tone="neutral">
              Active goal: {groupNumber(prefill.active.calories)} kcal{prefill.activeByClient ? ' · client edited' : ''}
            </Chip>
          ) : null}
          {prefill?.scan ? <Chip tone="success">InBody {shortDate(prefill.scan.measuredOn)} loaded</Chip> : prefill ? <Chip tone="info">No InBody scan yet</Chip> : null}
        </div>
        {prefillError ? <ErrorText code={prefillError.code} /> : null}
      </section>

      <div className={styles.columns}>
        <form className={calc.form} noValidate onSubmit={(e) => e.preventDefault()} aria-label="Body and profile">
          <h2 className={calc.sectionHeading}>Body &amp; profile</h2>
          <div className={calc.pair}>
            <NumberBox name="weight" label={`Weight (${units})`} hint={prefill?.scan?.weightKg != null ? `InBody · ${shortDate(prefill.scan.measuredOn)}` : undefined} value={weight} onChange={setWeight} rule={weightRule(units)} show={touched.has('weight')} onBlur={() => touch('weight')} />
            <NumberBox name="body-fat" label="Body fat (%)" hint={prefill?.scan?.bodyFatPct != null ? `InBody · ${shortDate(prefill.scan.measuredOn)}` : 'Optional'} value={bodyFat} onChange={setBodyFat} rule={RULES.bodyFat} show={touched.has('body-fat')} onBlur={() => touch('body-fat')} />
          </div>
          <div className={calc.pair}>
            <Segmented label="Sex" options={SEX_OPTIONS} value={sex} onChange={(v) => setSex(v as Sex)} />
            <NumberBox name="age" label="Age (years)" value={age} onChange={setAge} rule={RULES.age} show={touched.has('age')} onBlur={() => touch('age')} />
          </div>
          <div className={calc.pair}>
            {units === 'lb' ? (
              <div className={styles.feetInches}>
                <NumberBox name="height-ft" label="Height (ft)" hint={prefill?.scan?.heightCm != null ? 'From InBody BMI' : undefined} value={feet} onChange={setFeet} rule={FEET_RULE} show={touched.has('height-ft')} onBlur={() => touch('height-ft')} />
                <NumberBox name="height-in" label="(in)" value={inches} onChange={setInches} rule={INCH_RULE} show={touched.has('height-in')} onBlur={() => touch('height-in')} />
              </div>
            ) : (
              <NumberBox name="height" label="Height (cm)" hint={prefill?.scan?.heightCm != null ? 'From InBody BMI' : undefined} value={height} onChange={setHeight} rule={RULES.height} show={touched.has('height')} onBlur={() => touch('height')} />
            )}
            {bodyFatV === null ? (
              <NumberBox name="lean" label={`Lean mass (${units})`} hint="Optional, used without body fat. Everything except fat." value={lean} onChange={setLean} rule={leanRule(units)} show={touched.has('lean')} onBlur={() => touch('lean')} />
            ) : (
              <div className={styles.calcValue}>
                <span className={styles.calcLabel}>Lean mass</span>
                <b>{result?.leanMassKg == null ? '—' : `${text1(units === 'lb' ? result.leanMassKg / KG_PER_LB : result.leanMassKg)} ${units}`}</b>
                <span className={calc.muted}>Calculated</span>
              </div>
            )}
          </div>
          <p className={calc.muted} data-ph-safe="">
            Clear body fat to switch to Mifflin-St Jeor.
          </p>

          <fieldset className={calc.fieldset}>
            <legend className={calc.legend}>Activity</legend>
            <div className={styles.activity} role="radiogroup" aria-label="Activity">
              {ACTIVITY_LEVELS.map((a) => (
                <label key={a.key} className={styles.activityRow} data-on={activity === a.key ? '' : undefined}>
                  <input type="radio" name="activity" value={a.key} checked={activity === a.key} onChange={() => setActivity(a.key)} />
                  <span className={styles.activityText}>
                    <b>{a.label}</b>
                    <span>{a.sub}</span>
                  </span>
                  <span className={styles.factor}>×{a.factor}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className={calc.fieldset}>
            <legend className={calc.legend}>Goal</legend>
            {/* Full width like Sex; the legend above names it (no second "Goal" label). */}
            <div>
              <Segmented compact label="Goal" options={DIRECTION_OPTIONS} value={direction} onChange={(v) => setDirection(v as GoalDirection)} />
            </div>
            {direction !== 'maintain' ? <PillSelect label="Rate" name="rate" value={String(rate)} onChange={(v) => setRate(Number(v))} options={RATE_OPTIONS} /> : null}
            <p className={calc.muted} data-ph-safe="">
              {weightKg !== null && direction !== 'maintain'
                ? `${rate} lb a week is ${ratePercentOfWeight(weightKg, rate)}% of body weight. Suggested pace for this client: up to ${safeRateLb(weightKg, direction)} lb a week (${direction === 'lose' ? '1' : '0.5'}% of body weight). `
                : 'Suggested pace: lose up to 1% of body weight a week, gain up to 0.5%. '}
              The suggestion stays at or above BMR or 1,200 kcal women / 1,500 men, whichever is higher. You can type a lower number by hand.
            </p>
          </fieldset>
        </form>

        <section className={calc.result} aria-labelledby="macro-results">
          <div className={styles.resultHead}>
            <h2 id="macro-results" className={calc.sectionHeading}>
              Results
            </h2>
            <Button variant="quiet" size="compact" onClick={() => setEdited(null)} disabled={!edited} disabledReason="The numbers are the calculated ones." phSafe>
              Reset to calculated
            </Button>
          </div>
          {!result || !goal || !percents ? (
            <p className={calc.muted} data-ph-safe="">
              {waitingLine(invalid, FILL)}
            </p>
          ) : (
            <>
              <div className={styles.big3}>
                <div>
                  <small>BMR</small>
                  <b>{groupNumber(result.bmr)}</b>
                  <span>kcal / day</span>
                </div>
                <div>
                  <small>TDEE</small>
                  <b>{groupNumber(result.tdee)}</b>
                  <span>BMR × {ACTIVITY_LEVELS.find((a) => a.key === activity)?.factor}</span>
                </div>
                <div className={styles.hl}>
                  <label htmlFor="macro-kcal">
                    <small>Daily calories</small>
                  </label>
                  <input
                    id="macro-kcal"
                    className={styles.kcalInput}
                    inputMode="numeric"
                    value={groupNumber(goal.calories)}
                    onChange={(e) => editGoal(setGoalCalories(goal, Number(e.target.value.replace(/[^\d]/g, '')) || 0))}
                  />
                  <span>
                    {!edited && result.notes.some((n) => n.code === 'raised_to_minimum')
                      ? 'Recommended minimum'
                      : `${groupNumber(result.tdee)} ${result.adjustment < 0 ? '−' : '+'} ${groupNumber(Math.abs(result.adjustment))}, rounded to 50`}
                  </span>
                </div>
              </div>
              <p className={styles.method}>
                <Chip tone="info">{BMR_METHOD_NAMES[result.method]}</Chip>{' '}
                <span className={calc.muted}>
                  {result.method === 'katch_mcardle'
                    ? `${bodyFatV !== null ? 'Body fat known.' : 'Lean mass entered.'}${result.bmrMifflin !== null ? ` Mifflin-St Jeor would give BMR ${groupNumber(result.bmrMifflin)}.` : ''}`
                    : 'No body fat, so from height, weight, age and sex.'}
                </span>
              </p>
              {!edited
                ? suggestionNotes(result.notes, 'coach').map((t) => (
                    <p key={t} className={calc.muted} role="status">
                      {t}
                    </p>
                  ))
                : null}
              {warnings.map((w) => (
                <p key={w.code} className={styles.warning} role="status">
                  {w.text}
                </p>
              ))}

              <h3 className={styles.subHeading}>Macro split</h3>
              <div className={styles.presets} role="group" aria-label="Macro split">
                {MACRO_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className={styles.preset}
                    aria-pressed={shownPreset === p.key}
                    disabled={p.key === 'custom' && !edited}
                    onClick={() => {
                      if (p.key === 'custom') return;
                      setPreset(p.key);
                      setEdited(null);
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <table className={styles.macros}>
                <thead>
                  <tr>
                    <th scope="col">Macro</th>
                    <th scope="col">Grams</th>
                    <th scope="col">%</th>
                    <th scope="col">Recommended</th>
                  </tr>
                </thead>
                <tbody>
                  {MACRO_GRAM_KEYS.map((k) => (
                    <tr key={k}>
                      <th scope="row">
                        {MACRO_NAMES[k]}
                        {ranges ? (
                          <span className={styles.rangeUnder}>
                            {ranges[k].min}–{ranges[k].max} g
                          </span>
                        ) : null}
                      </th>
                      <td>
                        <input
                          aria-label={`${MACRO_NAMES[k]} grams`}
                          className={styles.cellInput}
                          inputMode="numeric"
                          value={String(goal[k])}
                          onChange={(e) => editGoal(setMacroGrams(goal, k, Number(e.target.value.replace(/[^\d]/g, '')) || 0))}
                        />{' '}
                        g
                      </td>
                      <td>
                        <input
                          aria-label={`${MACRO_NAMES[k]} percent`}
                          className={styles.cellInput}
                          inputMode="numeric"
                          value={String(percents[k])}
                          onChange={(e) => editGoal(setMacroPercent(goal, k, Number(e.target.value.replace(/[^\d]/g, '')) || 0))}
                        />{' '}
                        %
                      </td>
                      <td className={calc.muted}>
                        {ranges ? `${k === 'protein' ? '1.6–2.2 g/kg' : k === 'carbs' ? '40–55%' : '20–35%'} · ${ranges[k].min}–${ranges[k].max} g` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td>{groupNumber(goal.protein * 4 + goal.carbs * 4 + goal.fat * 9)} kcal</td>
                    <td>100%</td>
                    <td className={calc.muted}>Protein 4 · Carbs 4 · Fat 9 kcal per g</td>
                  </tr>
                </tfoot>
              </table>
            </>
          )}

          <div className={calc.save}>
            <TextAreaField label="Note for the history (optional)" name="note" value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
            <div className={styles.actions}>
              <Button variant="secondary" onClick={() => void save(false)} pending={pending === 'draft'} disabled={reason !== null || pending !== null} disabledReason={reason ?? undefined} phSafe>
                Save as draft
              </Button>
              <Button variant="primary" onClick={() => void save(true)} pending={pending === 'send'} disabled={reason !== null || pending !== null} disabledReason={reason ?? undefined} phSafe>
                {client ? `Save & send to ${client.firstName || 'client'}` : 'Save & send to client'}
              </Button>
            </div>
            {error ? <ErrorText code={error.code} /> : null}
            <p role="status" className={calc.savedLine}>
              {saved ? (
                <>
                  <span aria-hidden="true">✓ </span>
                  {saved.sent ? `Sent. ${clientName(saved.client)} gets a push and sees the new goals in Food. The old goal stays in history. ` : 'Draft saved. '}
                  <Link href={`/clients/${saved.client.id}/nutrition`}>Open {saved.client.firstName ? `${saved.client.firstName}’s` : 'their'} Nutrition</Link>
                </>
              ) : null}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
