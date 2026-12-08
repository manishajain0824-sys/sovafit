'use client';

import { useState } from 'react';
import {
  KG_PER_LB,
  VO2_CATEGORIES_SOURCE,
  VO2_LIMITS,
  checkNumber,
  estimateVo2Max,
  lbRange,
  vo2AgeBand,
  walkMinutes,
  weightInKg,
  type Sex,
  type Units,
} from '@caltracker/shared';
import { Chip } from '@/components/ui';
import { Segmented } from '@/components/flags/segmented';
import { useHydrated } from '@/lib/use-hydrated';
import { Announce, NumberBox, oneDecimal, valueOf, waitingLine, type NumberRule } from './fields';
import { SaveToClient, type ClientList } from './save-to-client';
import styles from './calculators.module.css';

const SEX_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
] as const;
const UNIT_OPTIONS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

const AGE: NumberRule = { what: 'Age', min: VO2_LIMITS.age.min, max: VO2_LIMITS.age.max, unit: 'years', whole: true };
const MINUTES: NumberRule = { what: 'Minutes', min: Math.floor(VO2_LIMITS.timeMin.min), max: VO2_LIMITS.timeMin.max, whole: true };
const SECONDS: NumberRule = { what: 'Seconds', min: 0, max: 59, whole: true, required: false };
const HR: NumberRule = { what: 'Heart rate', min: VO2_LIMITS.heartRate.min, max: VO2_LIMITS.heartRate.max, unit: 'bpm', whole: true };
// Pounds: the kilogram range widened to 1 decimal, so switching units never turns a valid weight invalid.
const weightRule = (unit: Units): NumberRule => ({ what: 'Weight', ...(unit === 'kg' ? VO2_LIMITS.weightKg : lbRange(VO2_LIMITS.weightKg)), unit });

function convertWeight(text: string, from: Units, to: Units): string {
  const c = checkNumber(text, { what: 'Weight', min: 0, max: 10_000, required: false });
  if (from === to || !c.ok || c.value === null) return text;
  return oneDecimal(to === 'lb' ? c.value / KG_PER_LB : c.value * KG_PER_LB);
}

const FILL = 'Fill in sex, age, weight, walk time and heart rate to see VO2 max.';

/** VO2 max from the Rockport 1-mile walk: sex, age, weight, walk time and heart rate at the finish. */
export function Vo2MaxCalculator({ units, clientList }: { units: Units; clientList: ClientList }) {
  const [sex, setSex] = useState<Sex | ''>('');
  const [age, setAge] = useState('');
  const [weight, setWeight] = useState('');
  const [unit, setUnit] = useState<Units>(units);
  const [min, setMin] = useState('');
  const [sec, setSec] = useState('');
  const [hr, setHr] = useState('');
  const hydrated = useHydrated();
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (name: string) => setTouched((t) => (t.has(name) ? t : new Set(t).add(name)));

  const invalid: string[] = [];
  const read = (text: string, rule: NumberRule) => {
    const c = checkNumber(text, rule);
    if (!c.ok && text.trim() !== '') invalid.push(rule.what);
    return c;
  };
  const ageV = valueOf(read(age, AGE));
  const weightV = valueOf(read(weight, weightRule(unit)));
  const minV = valueOf(read(min, MINUTES));
  const secCheck = read(sec, SECONDS);
  const hrV = valueOf(read(hr, HR));
  const timeMin = minV === null || !secCheck.ok ? null : walkMinutes(minV, secCheck.value ?? 0);
  const timeError = timeMin !== null && timeMin > VO2_LIMITS.timeMin.max ? `The walk time must be ${VO2_LIMITS.timeMin.min}–${VO2_LIMITS.timeMin.max} minutes.` : null;
  if (timeError) invalid.push('Seconds');
  const ready = sex !== '' && ageV !== null && weightV !== null && timeMin !== null && timeError === null && hrV !== null;
  const result = ready
    ? estimateVo2Max({ sex, age: ageV, weightKg: weightInKg(weightV, unit, VO2_LIMITS.weightKg), timeMin, heartRate: hrV })
    : null;
  const shown = result ? Math.round(result.vo2Max * 10) / 10 : null;
  const band = ageV === null ? null : vo2AgeBand(ageV);
  const outOfRange = 'These numbers give a result outside 10–100 mL/kg/min. Check the time, heart rate and weight.';
  const waiting = ready ? outOfRange : waitingLine(invalid, FILL);

  return (
    <div className={styles.layout}>
      <form className={styles.form} noValidate onSubmit={(e) => e.preventDefault()} data-hydrated={hydrated ? '' : undefined} aria-label="VO2 max walk test">
        <p className={styles.muted} data-ph-safe="">
          The client walks 1 mile (1.6 km) on a flat course as fast as they can without running, then you take their heart
          rate right away (15 seconds × 4).
        </p>
        <div className={styles.pair}>
          <Segmented label="Sex" options={SEX_OPTIONS} value={sex} onChange={(v) => setSex(v as Sex)} />
          <NumberBox name="age" label="Age (years)" value={age} onChange={setAge} rule={AGE} show={touched.has('age')} onBlur={() => touch('age')} />
        </div>
        <div className={styles.weightRow}>
          <NumberBox name="weight" label={`Weight (${unit})`} value={weight} onChange={setWeight} rule={weightRule(unit)} show={touched.has('weight')} onBlur={() => touch('weight')} />
          <Segmented
            compact
            label="Weight unit"
            options={UNIT_OPTIONS}
            value={unit}
            onChange={(v) => {
              const to = v as Units;
              setWeight((w) => convertWeight(w, unit, to));
              setUnit(to);
            }}
          />
        </div>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Time for the mile</legend>
          <div className={styles.pair}>
            <NumberBox name="minutes" label="Minutes" value={min} onChange={setMin} rule={MINUTES} show={touched.has('minutes')} onBlur={() => touch('minutes')} />
            <NumberBox name="seconds" label="Seconds" value={sec} onChange={setSec} rule={SECONDS} show={touched.has('seconds')} onBlur={() => touch('seconds')} />
          </div>
          {timeError && touched.has('seconds') ? (
            <p className={styles.muted} data-ph-safe="">
              {timeError}
            </p>
          ) : null}
        </fieldset>
        <NumberBox
          name="heart-rate"
          label="Heart rate at the finish (bpm)"
          hint="Beats in 15 seconds × 4, taken as soon as they stop."
          value={hr}
          onChange={setHr}
          rule={HR}
          show={touched.has('heart-rate')}
          onBlur={() => touch('heart-rate')}
        />
      </form>

      <section className={styles.result} aria-labelledby="vo2-result" data-calc-result="">
        <h2 id="vo2-result" className={styles.sectionHeading}>
          Result
        </h2>
        <Announce text={result ? `VO2 max ${oneDecimal(result.vo2Max)} millilitres per kilogram per minute${result.category ? `, ${result.category}` : ''}.` : ''} />
        {result && sex ? (
          <div>
            <p className={styles.bigNumber}>
              {oneDecimal(result.vo2Max)}
              <span className={styles.bigUnit}> mL/kg/min</span>
            </p>
            {result.category ? (
              <p className={styles.band}>
                <Chip tone="info" phSafe>
                  {result.category}
                </Chip>
                <span className={styles.muted}>
                  · Cooper Institute norms, {sex === 'male' ? 'men' : 'women'} {band}
                </span>
              </p>
            ) : null}
          </div>
        ) : (
          <p className={styles.muted} data-ph-safe="" data-calc-waiting="">
            {waiting}
          </p>
        )}
        <p className={styles.note} data-ph-safe="">
          An estimate for adults 18 and over: a lab treadmill test measures VO2 max directly.
        </p>
        <details className={styles.how}>
          <summary data-ph-safe="">How it’s calculated</summary>
          <p data-ph-safe="">
            Rockport 1-mile walk test (Kline et al., 1987): VO2 max = 132.853 − 0.0769 × weight in pounds (converted for
            you) − 0.3877 × age + 6.315 × sex (male 1, female 0) − 3.2649 × time in minutes − 0.1565 × heart rate.
          </p>
          <p data-ph-safe="">Categories: {VO2_CATEGORIES_SOURCE}, as reprinted in Heyward.</p>
        </details>
        <SaveToClient
          metricKey="vo2_max"
          value={shown}
          clientList={clientList}
          waiting={waiting}
          // The picked client's age fills an empty Age box (from their date of birth); a typed age is kept.
          onClientAge={(a) => {
            if (a !== null) setAge((cur) => (cur.trim() ? cur : String(a)));
          }}
        />
      </section>
    </div>
  );
}
