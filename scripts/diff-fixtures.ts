/**
 * Runs the TypeScript tax engine on thousands of random salaries and writes every input and result,
 * one JSON object per line, for the Java port's differential test (api/.../DifferentialTest.java).
 * Any difference between the two engines fails the API build.
 *
 *   node --import ./scripts/ts-hooks.mjs scripts/diff-fixtures.ts [out-file]
 *
 * DIFF_SEED fixes the random inputs (CI uses the run id, so a failure can be replayed),
 * DIFF_COUNT sets how many random salaries (default 10,000) and DIFF_REVERSE_COUNT how many
 * in-hand-to-CTC searches (default 250). Hand-picked edge cases are always added on top.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CITY_VALUES } from '../src/lib/city-options';
import { ctcForInHand, type ReverseQuery } from '../src/lib/reverse';
import type { CalculatorInput, ComponentValue } from '../src/lib/tax/calculate';
import { calculate } from '../src/lib/tax/calculate';
import { DEFAULT_INPUT } from '../src/lib/tax/defaults';
import { STATES } from '../src/lib/tax/professional-tax';

const out = process.argv[2] ?? 'build/diff-fixtures.ndjson';
const seed = Number(process.env.DIFF_SEED ?? Date.now() % 2 ** 31) >>> 0;
const count = Number(process.env.DIFF_COUNT ?? 10_000);
const reverseCount = Number(process.env.DIFF_REVERSE_COUNT ?? 250);

/** mulberry32: small, fast and the same on every machine, so a seed always replays. */
function prng(start: number): () => number {
  let a = start;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const random = prng(seed);
const chance = (p: number) => random() < p;
const between = (lo: number, hi: number) => lo + random() * (hi - lo);
const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
const step = (value: number, size: number) => Math.round(value / size) * size;
const logUniform = (lo: number, hi: number) => Math.exp(between(Math.log(lo), Math.log(hi)));
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
const percent = (value: number): ComponentValue => ({ unit: 'percent', value });
const rupees = (value: number): ComponentValue => ({ unit: 'rupees', value: Math.round(value) });

const STATE_CODES = [...STATES.map((s) => s.code), 'XX'];

/** Quick mode: the website's default structure with the few fields its Quick form asks for. */
function quickInput(ctc: number): CalculatorInput {
  return {
    ...DEFAULT_INPUT,
    ctc,
    stateCode: pick(STATE_CODES),
    city: pick(CITY_VALUES),
    monthlyRent: chance(0.5) ? 0 : int(2_000, 1_50_000),
    variable: percent(chance(0.6) ? 0 : int(1, 30)),
  };
}

/** Advanced mode: every field, including combinations that make the engine report errors. */
function advancedInput(ctc: number): CalculatorInput {
  return {
    ctc,
    joiningBonus: chance(0.85)
      ? 0
      : chance(0.1)
        ? ctc + int(0, 1_000)
        : Math.round(ctc * between(0, 0.3)),
    basic: chance(0.8) ? percent(step(between(25, 70), 0.5)) : rupees(ctc * between(0.2, 0.7)),
    hra: chance(0.85) ? percent(int(0, 50)) : rupees(ctc * between(0, 0.25)),
    lta: chance(0.6)
      ? percent(0)
      : chance(0.7)
        ? percent(step(between(0, 20), 0.5))
        : rupees(between(0, 60_000)),
    variable: chance(0.5)
      ? percent(0)
      : chance(0.8)
        ? percent(int(1, 30))
        : rupees(ctc * between(0, 0.3)),
    employerNps: chance(0.75)
      ? percent(0)
      : chance(0.8)
        ? percent(step(between(1, 14), 0.5))
        : rupees(ctc * between(0, 0.08)),
    specialAllowance: chance(0.85) ? 'balance' : rupees(ctc * between(0, 0.4)),
    pfMode: pick(['ceiling', 'ceiling', 'actual', 'none'] as const),
    employerPfInCtc: chance(0.85),
    employerEsiInCtc: chance(0.8),
    gratuityInCtc: chance(0.7),
    specialAllowanceAsWages: chance(0.15),
    age: chance(0.85) ? int(21, 59) : int(60, 90),
    resident: chance(0.93),
    employerType: chance(0.1) ? 'government' : 'other',
    employmentType: chance(0.2) ? 'fixed-term' : 'permanent',
    yearsOfService: step(between(0, 35), 0.01),
    disabled: chance(0.05),
    stateCode: pick(STATE_CODES),
    city: pick(CITY_VALUES),
    monthlyRent: chance(0.45) ? 0 : int(1_000, 2_00_000),
    ptCategory: chance(0.3) ? 'women' : 'men',
    ptOverrideMonthly: chance(0.9) ? null : chance(0.1) ? -1 : int(0, 300),
    deductions: {
      sec80C: chance(0.5) ? 0 : int(0, 2_50_000),
      nps80CCD1B: chance(0.7) ? 0 : int(0, 80_000),
      healthInsurance: chance(0.6) ? 0 : int(0, 1_20_000),
      selfOccupiedInterest: chance(0.7) ? 0 : int(0, 3_50_000),
    },
  };
}

/** Salaries where the rules change: slab edges, the rebate and its marginal relief, surcharge tiers. */
function edgeCases(): CalculatorInput[] {
  const cases: CalculatorInput[] = [];
  const quick = (ctc: number, extra: Partial<CalculatorInput> = {}) =>
    cases.push({ ...DEFAULT_INPUT, ctc, ...extra });
  for (let ctc = 12_50_000; ctc <= 14_50_000; ctc += 5_000) quick(ctc);
  for (let ctc = 4_80_000; ctc <= 5_60_000; ctc += 2_000) quick(ctc);
  for (const ctc of [
    1_00_000, 3_00_000, 4_00_000, 7_00_000, 8_00_000, 12_00_000, 12_75_000, 16_00_000, 20_00_000,
    24_00_000, 50_00_000, 52_00_000, 1_00_00_000, 1_05_00_000, 2_00_00_000, 2_10_00_000,
    5_00_00_000, 5_20_00_000, 10_00_00_000,
  ]) {
    quick(ctc);
    quick(ctc, { age: 62 });
    quick(ctc, { age: 81, resident: false });
  }
  // Every state's professional tax schedule, across its slabs, with the age exemptions.
  for (const { code } of STATES) {
    for (const ctc of [1_80_000, 3_00_000, 4_20_000, 6_00_000, 9_00_000, 15_00_000, 30_00_000]) {
      quick(ctc, { stateCode: code, city: code === 'TN' ? 'Chennai' : 'Other' });
    }
    quick(9_00_000, { stateCode: code, age: 66 });
    quick(9_00_000, { stateCode: code, ptCategory: 'women', city: 'Other' });
  }
  return cases;
}

const lines: string[] = [];
const write = (record: object) => lines.push(JSON.stringify(record));
// The results echo their input (twice); the test already has it, so those copies are left out.
const withoutEchoes = (key: string, value: unknown) => (key === 'input' ? undefined : value);

write({
  kind: 'meta',
  seed,
  count,
  reverseCount,
  // The Java API validates requests against these, so the test checks the two lists agree.
  states: STATES.map((s) => s.code),
  cities: CITY_VALUES,
});

const inputs = [
  ...edgeCases(),
  ...Array.from({ length: count }, () => {
    const ctc = Math.round(logUniform(1_00_000, 5_00_00_000));
    return chance(0.3) ? quickInput(ctc) : advancedInput(ctc);
  }),
];
for (const input of inputs) {
  const result = JSON.parse(JSON.stringify(calculate(input), withoutEchoes));
  write({ kind: 'calculate', input, result });
}

const queries: ReverseQuery[] = [
  { inHand: 30_000, stateCode: 'KA', city: 'Bengaluru', monthlyRent: 0, variablePercent: 0 },
  { inHand: 1_00_000, stateCode: 'KA', city: 'Bengaluru', monthlyRent: 0, variablePercent: 0 },
  ...Array.from({ length: reverseCount }, () => ({
    inHand: step(logUniform(5_000, 5_00_000), 500),
    stateCode: pick(STATE_CODES),
    city: pick(CITY_VALUES),
    monthlyRent: chance(0.5) ? 0 : int(2_000, 1_00_000),
    variablePercent: chance(0.7) ? 0 : int(1, 30),
  })),
];
for (const query of queries) {
  write({ kind: 'reverse', query, outcome: ctcForInHand(query) });
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(
  `Wrote ${inputs.length} calculations and ${queries.length} in-hand searches to ${out} (seed ${seed}).`,
);
