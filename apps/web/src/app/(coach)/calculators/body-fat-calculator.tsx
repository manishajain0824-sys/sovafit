'use client';

import { useState } from 'react';
import {
  BODY_FAT_LIMITS,
  KG_PER_LB,
  SKINFOLD_METHODS,
  SKINFOLD_METHOD_KEYS,
  SKINFOLD_SITES,
  checkNumber,
  estimateBodyFat,
  lbRange,
  skinfoldSites,
  weightInKg,
  type Sex,
  type SkinfoldMethod,
  type SkinfoldSite,
  type Units,
} from '@caltracker/shared';
import { Chip } from '@/components/ui';
import { Segmented } from '@/components/flags/segmented';
import { useHydrated } from '@/lib/use-hydrated';
import { Announce, NumberBox, PillSelect, oneDecimal, valueOf, waitingLine, type NumberRule } from './fields';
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
const METHOD_OPTIONS = SKINFOLD_METHOD_KEYS.map((m) => ({ value: m, label: SKINFOLD_METHODS[m].name }));

// Pounds: the kilogram range widened to 1 decimal, so switching units never turns a valid weight invalid.
const weightRule = (unit: Units): NumberRule => ({
  what: 'Weight',
  ...(unit === 'kg' ? BODY_FAT_LIMITS.weightKg : lbRange(BODY_FAT_LIMITS.weightKg)),
  unit,
  required: false,
});
const skinfoldRule = (site: SkinfoldSite): NumberRule => ({ what: SKINFOLD_SITES[site].label, min: BODY_FAT_LIMITS.skinfoldMm.min, max: BODY_FAT_LIMITS.skinfoldMm.max, unit: 'mm' });

/** Converts a typed weight when the unit changes (blank or invalid text stays as typed). */
function convertWeight(text: string, from: Units, to: Units): string {
  const c = checkNumber(text, { what: 'Weight', min: 0, max: 10_000, required: false });
  if (from === to || !c.ok || c.value === null) return text;
  return oneDecimal(to === 'lb' ? c.value / KG_PER_LB : c.value * KG_PER_LB);
}

const FILL = 'Fill in sex, age and every skinfold to see body fat.';

/** Skinfold body fat: method, sex, age, the method's sites in mm, optional weight; the result updates as you type. */
export function BodyFatCalculator({ units, clientList }: { units: Units; clientList: ClientList }) {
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
  // Boxes with something typed that isn't allowed: named in the result card ("Fix the highlighted fields…").
  const invalid: string[] = [];
  const read = (text: string, rule: NumberRule) => {
    const c = checkNumber(text, rule);
    if (!c.ok && text.trim() !== '') invalid.push(rule.what);
    return c;
  };
  const ageV = valueOf(read(age, ageRule));
  const foldValues: Partial<Record<SkinfoldSite, number>> = {};
  let foldsOk = sites.length > 0;
  for (const s of sites) {
    const v = valueOf(read(folds[s] ?? '', skinfoldRule(s)));
    if (v === null) foldsOk = false;
    else foldValues[s] = v;
  }
  const weightCheck = read(weight, weightRule(unit));
  const weightV = valueOf(weightCheck);
  const weightKg = weightV === null ? undefined : weightInKg(weightV, unit, BODY_FAT_LIMITS.weightKg);
  const ready = sex !== '' && ageV !== null && foldsOk && weightCheck.ok;
  const result = ready ? estimateBodyFat({ method, sex, age: ageV, skinfoldsMm: foldValues, weightKg }) : null;
  const shown = result ? Math.round(result.bodyFatPct * 10) / 10 : null;
  const massText = (kg: number) => `${oneDecimal(unit === 'kg' ? kg : kg / KG_PER_LB)} ${unit}`;
  const sexWord = sex === 'male' ? 'men' : 'women';
  const outOfRange = 'These measurements give a result outside 1–75 %. Check each skinfold and the age.';
  const waiting = ready ? outOfRange : waitingLine(invalid, FILL);

  return (
    <div className={styles.layout}>
      <form className={styles.form} noValidate onSubmit={(e) => e.preventDefault()} data-hydrated={hydrated ? '' : undefined} aria-label="Skinfold body fat">
        <PillSelect label="Method" name="method" value={method} onChange={(v) => setMethod(v as SkinfoldMethod)} options={METHOD_OPTIONS} />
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
        <Announce text={result ? `Body fat ${oneDecimal(result.bodyFatPct)} %, ${result.band}.` : ''} />
        {result && sex ? (
          <div>
            <p className={styles.bigNumber}>
              {oneDecimal(result.bodyFatPct)}
              <span className={styles.bigUnit}> % body fat</span>
            </p>
            <p className={styles.band}>
              <Chip tone="info" phSafe>
                {result.band}
              </Chip>
              <span className={styles.muted} data-ph-safe="">
                · ACE chart for {sexWord}
              </span>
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
          </div>
        ) : (
          <p className={styles.muted} data-ph-safe="" data-calc-waiting="">
            {waiting}
          </p>
        )}
        <p className={styles.note} data-ph-safe="">
          An estimate: skinfold equations are typically within about ±3–4 % of lab methods.
        </p>
        <details className={styles.how}>
          <summary data-ph-safe="">How it’s calculated</summary>
          <p data-ph-safe="">
            {SKINFOLD_METHODS[method].name}: body density from the sum of the skinfolds and age, then body fat by the Siri
            equation (495 ÷ density − 450).
          </p>
          {result ? (
            <p>
              Sum of skinfolds {oneDecimal(result.sumMm)} mm · body density {result.density.toFixed(4)} g/cm³
            </p>
          ) : null}
          <p data-ph-safe="">
            Sources: {SKINFOLD_METHODS[method].source}. Categories: American Council on Exercise (ACE) body fat chart.
          </p>
        </details>
        <SaveToClient
          metricKey="body_fat_pct"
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
