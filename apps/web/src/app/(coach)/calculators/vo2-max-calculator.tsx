'use client';

import { useState } from 'react';
import { KG_PER_LB, VO2_CATEGORIES_SOURCE, VO2_LIMITS, checkNumber, estimateVo2Max, walkMinutes, type Sex, type Units } from '@caltracker/shared';
import { Chip } from '@/components/ui';
import type { ComboClient } from '@/components/client-combobox/client-combobox';
import { Segmented } from '@/components/flags/segmented';
import { useHydrated } from '@/lib/use-hydrated';
import { NumberBox, oneDecimal, valueOf, type NumberRule } from './fields';
import { SaveToClient } from './save-to-client';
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
const weightRule = (unit: Units): NumberRule =>
  unit === 'kg'
    ? { what: 'Weight', min: VO2_LIMITS.weightKg.min, max: VO2_LIMITS.weightKg.max, unit: 'kg' }
    : { what: 'Weight', min: Math.ceil(VO2_LIMITS.weightKg.min / KG_PER_LB), max: Math.floor(VO2_LIMITS.weightKg.max / KG_PER_LB), unit: 'lb' };

function convertWeight(text: string, from: Units, to: Units): string {
  const c = checkNumber(text, { what: 'Weight', min: 0, max: 10_000, required: false });
  if (from === to || !c.ok || c.value === null) return text;
  return oneDecimal(to === 'lb' ? c.value / KG_PER_LB : c.value * KG_PER_LB);
}

/** VO2 max from the Rockport 1-mile walk: sex, age, weight, walk time and heart rate at the finish. */
export function Vo2MaxCalculator({ units, clients }: { units: Units; clients: readonly ComboClient[] }) {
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

  const ageV = valueOf(checkNumber(age, AGE));
  const weightV = valueOf(checkNumber(weight, weightRule(unit)));
  const minV = valueOf(checkNumber(min, MINUTES));
  const secCheck = checkNumber(sec, SECONDS);
  const hrV = valueOf(checkNumber(hr, HR));
  const timeMin = minV === null || !secCheck.ok ? null : walkMinutes(minV, secCheck.value ?? 0);
  const timeError = timeMin !== null && timeMin > VO2_LIMITS.timeMin.max ? `The walk time must be ${VO2_LIMITS.timeMin.min}–${VO2_LIMITS.timeMin.max} minutes.` : null;
  const ready = sex !== '' && ageV !== null && weightV !== null && timeMin !== null && timeError === null && hrV !== null;
  const result = ready
    ? estimateVo2Max({ sex, age: ageV, weightKg: unit === 'kg' ? weightV : weightV * KG_PER_LB, timeMin, heartRate: hrV })
    : null;
  const shown = result ? Math.round(result.vo2Max * 10) / 10 : null;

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
        <div aria-live="polite" aria-atomic="true">
          {result && sex ? (
            <>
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
                    {' '}
                    for {sex === 'male' ? 'a man' : 'a woman'} aged {ageV} ({VO2_CATEGORIES_SOURCE})
                  </span>
                </p>
              ) : null}
            </>
          ) : ready ? (
            <p className={styles.muted} data-ph-safe="">
              These numbers give a result outside 10–100 mL/kg/min. Check the time, heart rate and weight.
            </p>
          ) : (
            <p className={styles.muted} data-ph-safe="">
              Fill in sex, age, weight, walk time and heart rate to see VO2 max.
            </p>
          )}
        </div>
        <p className={styles.method} data-ph-safe="">
          Rockport 1-mile walk test (Kline et al., 1987): VO2 max = 132.853 − 0.0769 × weight (lb) − 0.3877 × age + 6.315 ×
          sex (male 1, female 0) − 3.2649 × time (min) − 0.1565 × heart rate.
        </p>
        <p className={styles.note} data-ph-safe="">
          An estimate for adults 18 and over: a lab treadmill test measures VO2 max directly.
        </p>
        <SaveToClient metricKey="vo2_max" value={shown} clients={clients} />
      </section>
    </div>
  );
}
