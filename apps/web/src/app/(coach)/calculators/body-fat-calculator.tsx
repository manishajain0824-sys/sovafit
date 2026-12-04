'use client';

import { useState } from 'react';
import {
  BODY_FAT_BANDS_SOURCE,
  BODY_FAT_LIMITS,
  KG_PER_LB,
  SKINFOLD_METHODS,
  SKINFOLD_METHOD_KEYS,
  SKINFOLD_SITES,
  checkNumber,
  estimateBodyFat,
  skinfoldSites,
  type Sex,
  type SkinfoldMethod,
  type SkinfoldSite,
  type Units,
} from '@caltracker/shared';
import { Chip, SelectField } from '@/components/ui';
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

const weightRule = (unit: Units): NumberRule =>
  unit === 'kg'
    ? { what: 'Weight', min: BODY_FAT_LIMITS.weightKg.min, max: BODY_FAT_LIMITS.weightKg.max, unit: 'kg', required: false }
    : { what: 'Weight', min: Math.ceil(BODY_FAT_LIMITS.weightKg.min / KG_PER_LB), max: Math.floor(BODY_FAT_LIMITS.weightKg.max / KG_PER_LB), unit: 'lb', required: false };
const skinfoldRule = (site: SkinfoldSite): NumberRule => ({ what: SKINFOLD_SITES[site].label, min: BODY_FAT_LIMITS.skinfoldMm.min, max: BODY_FAT_LIMITS.skinfoldMm.max, unit: 'mm' });

/** Converts a typed weight when the unit changes (blank or invalid text stays as typed). */
function convertWeight(text: string, from: Units, to: Units): string {
  const c = checkNumber(text, { what: 'Weight', min: 0, max: 10_000, required: false });
  if (from === to || !c.ok || c.value === null) return text;
  return oneDecimal(to === 'lb' ? c.value / KG_PER_LB : c.value * KG_PER_LB);
}

/** Skinfold body fat: method, sex, age, the method's sites in mm, optional weight; the result updates as you type. */
export function BodyFatCalculator({ units, clients }: { units: Units; clients: readonly ComboClient[] }) {
  const [method, setMethod] = useState<SkinfoldMethod>('jp3');
  const [sex, setSex] = useState<Sex | ''>('');
  const [age, setAge] = useState('');
  const [folds, setFolds] = useState<Partial<Record<SkinfoldSite, string>>>({});
  const [weight, setWeight] = useState('');
  const [unit, setUnit] = useState<Units>(units);
  const hydrated = useHydrated();
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (name: string) => setTouched((t) => (t.has(name) ? t : new Set(t).add(name)));

  const ageRule: NumberRule = { what: 'Age', min: SKINFOLD_METHODS[method].minAge, max: BODY_FAT_LIMITS.age.max, unit: 'years', whole: true };
  const sites = sex ? skinfoldSites(method, sex) : method === 'jp3' ? [] : skinfoldSites(method, 'female');
  const ageV = valueOf(checkNumber(age, ageRule));
  const weightCheck = checkNumber(weight, weightRule(unit));
  const weightV = valueOf(weightCheck);
  const weightKg = weightV === null ? undefined : unit === 'kg' ? weightV : weightV * KG_PER_LB;
  const foldValues: Partial<Record<SkinfoldSite, number>> = {};
  let foldsOk = sites.length > 0;
  for (const s of sites) {
    const v = valueOf(checkNumber(folds[s] ?? '', skinfoldRule(s)));
    if (v === null) foldsOk = false;
    else foldValues[s] = v;
  }
  const ready = sex !== '' && ageV !== null && foldsOk && weightCheck.ok;
  const result = ready ? estimateBodyFat({ method, sex, age: ageV, skinfoldsMm: foldValues, weightKg }) : null;
  const shown = result ? Math.round(result.bodyFatPct * 10) / 10 : null;
  const massText = (kg: number) => `${oneDecimal(unit === 'kg' ? kg : kg / KG_PER_LB)} ${unit}`;

  return (
    <div className={styles.layout}>
      <form className={styles.form} noValidate onSubmit={(e) => e.preventDefault()} data-hydrated={hydrated ? '' : undefined} aria-label="Skinfold body fat">
        <SelectField label="Method" value={method} onChange={(e) => setMethod(e.target.value as SkinfoldMethod)} name="method">
          {SKINFOLD_METHOD_KEYS.map((m) => (
            <option key={m} value={m}>
              {SKINFOLD_METHODS[m].name}
            </option>
          ))}
        </SelectField>
        <div className={styles.pair}>
          <Segmented label="Sex" options={SEX_OPTIONS} value={sex} onChange={(v) => setSex(v as Sex)} />
          <NumberBox name="age" label="Age (years)" value={age} onChange={setAge} rule={ageRule} show={touched.has('age')} onBlur={() => touch('age')} />
        </div>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Skinfolds (mm)</legend>
          {sites.length === 0 ? (
            <p className={styles.muted} data-ph-safe="">
              Pick sex to see the 3 sites: chest, abdomen and thigh for men; triceps, suprailiac and thigh for women.
            </p>
          ) : (
            <div className={styles.sites}>
              {sites.map((s) => (
                <NumberBox
                  key={s}
                  name={`fold-${s}`}
                  label={`${SKINFOLD_SITES[s].label} (mm)`}
                  hint={SKINFOLD_SITES[s].hint}
                  value={folds[s] ?? ''}
                  onChange={(v) => setFolds((f) => ({ ...f, [s]: v }))}
                  rule={skinfoldRule(s)}
                  show={touched.has(`fold-${s}`)}
                  onBlur={() => touch(`fold-${s}`)}
                />
              ))}
            </div>
          )}
          <p className={styles.muted} data-ph-safe="">
            Right side of the body, standing relaxed. Take each site twice and use the average.
          </p>
        </fieldset>

        <div className={styles.weightRow}>
          <NumberBox
            name="weight"
            label={`Weight (${unit}, optional)`}
            hint="For fat mass and lean mass."
            value={weight}
            onChange={setWeight}
            rule={weightRule(unit)}
            show={touched.has('weight')}
            onBlur={() => touch('weight')}
          />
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
      </form>

      <section className={styles.result} aria-labelledby="bf-result" data-calc-result="">
        <h2 id="bf-result" className={styles.sectionHeading}>
          Result
        </h2>
        <div aria-live="polite" aria-atomic="true">
          {result && shown !== null && sex ? (
            <>
              <p className={styles.bigNumber}>
                {oneDecimal(result.bodyFatPct)}
                <span className={styles.bigUnit}> % body fat</span>
              </p>
              <p className={styles.band}>
                <Chip tone="info" phSafe>
                  {result.band}
                </Chip>
                <span className={styles.muted}> for {sex === 'male' ? 'men' : 'women'} ({BODY_FAT_BANDS_SOURCE})</span>
              </p>
              {result.fatMassKg !== null && result.leanMassKg !== null ? (
                <dl className={styles.masses}>
                  <div>
                    <dt>Fat mass</dt>
                    <dd>{massText(result.fatMassKg)}</dd>
                  </div>
                  <div>
                    <dt>Lean mass</dt>
                    <dd>{massText(result.leanMassKg)}</dd>
                  </div>
                </dl>
              ) : null}
              <p className={styles.muted}>
                Sum of skinfolds {oneDecimal(result.sumMm)} mm · body density {result.density.toFixed(4)} g/cm³
              </p>
            </>
          ) : ready ? (
            <p className={styles.muted} data-ph-safe="">
              These measurements give a result outside 1–75 %. Check each skinfold and the age.
            </p>
          ) : (
            <p className={styles.muted} data-ph-safe="">
              Fill in sex, age and every skinfold to see body fat.
            </p>
          )}
        </div>
        <p className={styles.method} data-ph-safe="">
          {SKINFOLD_METHODS[method].name}, body fat by the Siri equation (495 ÷ density − 450). Source: {SKINFOLD_METHODS[method].source}.
        </p>
        <p className={styles.note} data-ph-safe="">
          An estimate: skinfold equations are typically within about ±3–4 % of lab methods.
        </p>
        <SaveToClient metricKey="body_fat_pct" value={shown} clients={clients} />
      </section>
    </div>
  );
}
