/**
 * In-hand pay for fresher offers: the packages people commonly quote for the big IT employers, and
 * what each pays a month on the calculator's standard structure.
 *
 * The packages are reported figures (news, placement sites, candidates), not company statements,
 * so the page says so and lets readers type their own. Two parts of a headline package never reach
 * the monthly salary, and they decide most of the surprises: variable pay and one-time bonuses.
 *
 * Shared by the page's build-time render and its browser script, so both show the same thing.
 */

import { formatCompactRupees, formatRupees } from './format';
import { calculate, type CalculatorInput } from './tax/calculate';
import { DEFAULT_INPUT } from './tax/defaults';
import type { Regime } from './tax/rates';
import { encodeState } from './url-state';

export interface FresherPackage {
  role: string;
  /** The whole package, in lakh a year. */
  lpa: number;
  /** The part of it reported as paid once, in rupees. */
  oneTime?: number;
}

export interface FresherCompany {
  id: string;
  name: string;
  packages: readonly FresherPackage[];
}

/** Checked 1 January 2027, for the 2026 and 2027 batches. */
export const FRESHER_COMPANIES: readonly FresherCompany[] = [
  {
    id: 'tcs',
    name: 'TCS',
    packages: [
      { role: 'Ninja', lpa: 3.36 },
      { role: 'Digital', lpa: 7 },
      { role: 'Prime', lpa: 9 },
    ],
  },
  {
    id: 'infosys',
    name: 'Infosys',
    packages: [
      { role: 'System Engineer', lpa: 3.6 },
      { role: 'Digital Specialist Engineer', lpa: 7 },
      { role: 'Specialist Programmer L1', lpa: 11 },
      { role: 'Specialist Programmer L2', lpa: 16 },
      { role: 'Specialist Programmer L3', lpa: 21 },
    ],
  },
  {
    id: 'wipro',
    name: 'Wipro',
    packages: [
      { role: 'Project Engineer (Elite)', lpa: 3.5 },
      { role: 'Turbo', lpa: 6.5 },
    ],
  },
  {
    id: 'accenture',
    name: 'Accenture',
    packages: [
      { role: 'Associate Software Engineer', lpa: 4.5 },
      { role: 'Advanced Associate Software Engineer', lpa: 6.5 },
    ],
  },
  {
    id: 'cognizant',
    name: 'Cognizant',
    packages: [
      { role: 'GenC', lpa: 4 },
      { role: 'GenC Elevate (with bonus)', lpa: 5.4, oneTime: 1_40_000 },
      { role: 'GenC Next', lpa: 6.75 },
    ],
  },
  {
    id: 'capgemini',
    name: 'Capgemini',
    packages: [
      { role: 'Analyst', lpa: 4.25 },
      { role: 'Analyst Star', lpa: 5.75 },
      { role: 'Senior Analyst', lpa: 7.5 },
    ],
  },
  {
    id: 'hcltech',
    name: 'HCLTech',
    packages: [
      { role: 'Ascend, New Vistas locations', lpa: 3.75 },
      { role: 'Ascend', lpa: 4.5 },
      { role: 'Polaris', lpa: 10 },
      { role: 'Elite Engineer', lpa: 18 },
    ],
  },
];

export interface FresherQuery {
  /** The whole package a year. */
  ctc: number | null;
  /** Joining, skill or retention bonus counted in the package but paid once. */
  oneTime: number;
  /** Variable pay, as a percentage of the recurring CTC. */
  variablePercent: number;
  stateCode: string;
  city: string;
}

export interface FresherPay {
  monthly: number;
  regime: Regime;
  /** Income tax a year. */
  tax: number;
  /** Everything else in a twelfth of the package. With `monthly`, these add up to it. */
  rest: { label: string; note: string; amount: number }[];
  /** PF deducted a month under the wage ceiling in force now, when it differs from the average. */
  pfNow: number | null;
}

export function fresherInput(q: FresherQuery): CalculatorInput {
  return {
    ...DEFAULT_INPUT,
    age: 22,
    ctc: q.ctc ?? 0,
    joiningBonus: q.oneTime,
    variable: { unit: 'percent', value: q.variablePercent },
    // Half of the fixed pay, so that a large variable part still leaves room for the rest.
    basic: { unit: 'percent', value: 50 * (1 - q.variablePercent / 100) },
    stateCode: q.stateCode,
    city: q.city,
  };
}

export function fresherPay(q: FresherQuery): FresherPay | null {
  if (q.ctc === null || q.oneTime >= q.ctc) return null;
  const result = calculate(fresherInput(q));
  if (result.errors.length > 0) return null;
  const best = result.regimes[result.better];
  const { annual, pf, esi } = result.structure;
  const pfNow = pf.employeeByMonth.at(-1) ?? pf.employee;
  return {
    monthly: best.monthlyTakeHome,
    regime: result.better,
    tax: best.tax.totalTax,
    pfNow: Math.abs(pfNow - pf.employee) > 0.5 ? pfNow : null,
    rest: [
      { label: 'One-time bonus', note: 'paid once, not monthly', amount: q.oneTime / 12 },
      { label: 'Variable pay', note: 'paid separately, if earned', amount: annual.variable / 12 },
      { label: 'Your PF', note: 'your savings', amount: pf.employee },
      { label: "Employer's PF", note: 'your savings too', amount: annual.employerPf / 12 },
      { label: 'Gratuity', note: 'paid when you leave, if eligible', amount: annual.gratuity / 12 },
      { label: 'ESI, both shares', note: 'medical cover', amount: esi.employee + esi.employer },
      { label: 'Professional tax', note: 'state tax', amount: result.professionalTax.annual / 12 },
      { label: 'Income tax', note: `${result.better} regime`, amount: best.tax.totalTax / 12 },
    ].filter(({ amount }) => amount >= 0.5),
  };
}

/** Link to the full calculator with this offer filled in. */
export function fresherCalculatorLink(q: FresherQuery): string {
  const mode = q.variablePercent > 0 ? 'advanced' : 'quick';
  const query = encodeState({ mode, input: { ...fresherInput(q), age: DEFAULT_INPUT.age } });
  return query ? `/?${query}` : '/';
}

const LINK = 'font-medium text-accent-ink underline underline-offset-4';
const message = (text: string) => `<p class="text-sm text-ink-2">${text}</p>`;

export function renderFresher(q: FresherQuery): string {
  if (q.ctc === null || q.ctc < 1_00_000) {
    return message('Enter the package a year, like 3.36 L or 3,36,000.');
  }
  if (q.ctc > 10_00_00_000) return message('That is beyond what the calculator covers.');
  if (q.variablePercent < 0 || q.variablePercent >= 100) {
    return message('Variable pay has to be less than 100% of the package.');
  }
  if (q.oneTime >= q.ctc) return message('The one-time bonus has to be less than the package.');
  const pay = fresherPay(q);
  if (!pay) return message('These figures do not make a salary the calculator can work out.');

  const month = q.ctc / 12;
  const rows = pay.rest
    .map(
      (r) => `<li class="flex items-baseline gap-3 py-2">
        <span class="min-w-0 flex-1 text-ink-2">${r.label} <span class="text-xs text-ink-3">${r.note}</span></span>
        <span class="font-medium whitespace-nowrap tabular-nums text-ink">${formatRupees(r.amount)}</span>
      </li>`,
    )
    .join('');
  const now =
    pay.pfNow === null
      ? ''
      : `<p class="callout mt-5 p-3 text-sm text-ink-2">PF here is this year's average. On the ₹25,000 ceiling in force now it is ${formatRupees(pay.pfNow)} a month from each side, so a new joiner gets a little less in hand and more in PF. <a href="/provident-fund" class="${LINK}">What changed</a>.</p>`;

  return `<p class="text-sm font-medium text-ink-2">In hand on a package of ${formatCompactRupees(q.ctc)}</p>
    <p class="mt-2 text-figure font-semibold tabular-nums text-ink">${formatRupees(pay.monthly)}<span class="ml-2 text-2xl font-semibold tracking-normal text-ink-3">a month</span></p>
    <p class="mt-5 text-sm font-semibold text-ink">Where the rest of the ${formatRupees(month)} a month goes</p>
    <ul class="mt-1 divide-y divide-line text-sm">${rows}</ul>
    ${now}
    <p class="mt-5 text-sm"><a href="${fresherCalculatorLink(q)}" class="${LINK}">Open this offer in the full calculator</a></p>`;
}
