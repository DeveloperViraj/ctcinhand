/**
 * Full and final settlement: what is due when you leave a job, item by item, and which parts are
 * tax-free. Salary for the days worked, unused leave and gratuity, less PF, notice not served and
 * anything else owed.
 *
 * Employers choose how a day's leave or notice is priced, so both are options. Income tax on the
 * rest depends on the whole year's pay, so it is left to the reader's payslip.
 *
 * Shared by the page's build-time render and its browser script, so both show the same thing.
 */

import { formatRupees } from './format';
import { estimateGratuity, type EmploymentType } from './tax/gratuity';
import { computeCodeWages } from './tax/labour-code-wages';
import { EPF, type PfMode } from './tax/provident-fund';

/** What one day is worth: a month's gross or basic pay over 30 or 26 days. */
export const DAY_BASES = [
  { id: 'basic30', label: 'Basic pay ÷ 30 days', pay: 'basic', days: 30 },
  { id: 'basic26', label: 'Basic pay ÷ 26 days', pay: 'basic', days: 26 },
  { id: 'gross30', label: 'Gross pay ÷ 30 days', pay: 'gross', days: 30 },
  { id: 'gross26', label: 'Gross pay ÷ 26 days', pay: 'gross', days: 26 },
] as const;
export type DayBasis = (typeof DAY_BASES)[number]['id'];

/** Income-tax Act 2025, s.19: leave paid on leaving, for people outside government service. */
export const LEAVE_EXEMPTION = {
  lifetime: 25_00_000,
  averageMonths: 10,
  daysPerYear: 30,
} as const;

/** Code on Wages, s.18(3): deductions stop at half the wages for the period. */
export const DEDUCTION_LIMIT = 0.5;

export interface SettlementQuery {
  /** Fixed pay a month before deductions. */
  gross: number | null;
  /** Basic and DA a month. */
  basic: number | null;
  daysWorked: number;
  daysInMonth: number;
  leaveDays: number;
  leaveBasis: DayBasis;
  years: number;
  months: number;
  employment: EmploymentType;
  noticeDays: number;
  noticeBasis: DayBasis;
  pfMode: PfMode;
  otherDues: number;
  otherDeductions: number;
}

export interface Settlement {
  salary: number;
  leave: number;
  gratuity: number;
  otherDues: number;
  pf: number;
  notice: number;
  otherDeductions: number;
  /** Negative when more is owed to the employer than is due. */
  net: number;
  leaveTaxFree: number;
  /** What counts as salary income for the year. */
  taxable: number;
  gratuityEligible: boolean;
  gratuityMinimumYears: number;
  overDeductionLimit: boolean;
}

export function dayPay(basis: DayBasis, gross: number, basic: number): number {
  const { pay, days } = DAY_BASES.find(({ id }) => id === basis)!;
  return (pay === 'gross' ? gross : basic) / days;
}

const pfOn = (wages: number, mode: PfMode) =>
  mode === 'none' ? 0 : mode === 'ceiling' ? Math.min(wages, EPF.wageCeiling) : wages;

/**
 * Labour Code wages: basic, or half of all pay when that is more. The employer's PF is part of that
 * pay and is itself worked out on wages, so it is repeated; each pass leaves 6% of the last error.
 */
function codeWages(basic: number, gross: number, mode: PfMode): number {
  let wages = basic;
  for (let pass = 0; pass < 12; pass++) {
    wages = computeCodeWages({
      basicDa: basic,
      testedAllowances: gross - basic,
      allowancesAsWages: 0,
      employerPf: pfOn(wages, mode) * EPF.employerRate,
    }).wages;
  }
  return wages;
}

/** The tax-free part of leave encashment on leaving: the least of the four limits. */
export function leaveTaxFree(paid: number, basic: number, days: number, years: number): number {
  const counted = Math.min(days, LEAVE_EXEMPTION.daysPerYear * Math.floor(years));
  return Math.min(
    paid,
    LEAVE_EXEMPTION.averageMonths * basic,
    (counted * basic) / 30,
    LEAVE_EXEMPTION.lifetime,
  );
}

export function settle(q: SettlementQuery & { gross: number; basic: number }): Settlement {
  const share = q.daysWorked / q.daysInMonth;
  const service = q.years + q.months / 12;

  const salary = q.gross * share;
  const leave = q.leaveDays * dayPay(q.leaveBasis, q.gross, q.basic);
  const gratuity = estimateGratuity(codeWages(q.basic, q.gross, q.pfMode), service, q.employment);
  const pf = pfOn(codeWages(q.basic * share, salary, q.pfMode), q.pfMode) * EPF.employeeRate;
  const notice = q.noticeDays * dayPay(q.noticeBasis, q.gross, q.basic);
  const deductions = pf + notice + q.otherDeductions;
  const taxFree = leaveTaxFree(leave, q.basic, q.leaveDays, service);

  return {
    salary,
    leave,
    gratuity: gratuity.amount,
    otherDues: q.otherDues,
    pf,
    notice,
    otherDeductions: q.otherDeductions,
    net: salary + leave + gratuity.amount + q.otherDues - deductions,
    leaveTaxFree: taxFree,
    taxable: salary + leave - taxFree + q.otherDues,
    gratuityEligible: gratuity.eligible,
    gratuityMinimumYears: gratuity.minimumYears,
    overDeductionLimit: deductions > salary * DEDUCTION_LIMIT + 0.5,
  };
}

const LINK = 'font-medium text-accent-ink underline underline-offset-4';
const message = (text: string) => `<p class="text-sm text-ink-2">${text}</p>`;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function renderSettlement(q: SettlementQuery): string {
  const { gross, basic } = q;
  if (gross === null || gross < 1_000) return message('Enter your gross pay a month.');
  if (basic === null || basic <= 0) return message('Enter your basic pay a month.');
  if (basic > gross) return message('Basic pay cannot be more than gross pay.');
  if (gross > 5_00_00_000) return message('That is beyond what the calculator covers.');
  if (!(q.daysInMonth >= 26 && q.daysInMonth <= 31)) {
    return message('Days in the month go from 26 to 31.');
  }
  if (!(q.daysWorked >= 0 && q.daysWorked <= q.daysInMonth)) {
    return message(`Days to be paid has to be between 0 and ${q.daysInMonth}.`);
  }
  if (!(q.months >= 0 && q.months <= 11)) return message('Extra months go from 0 to 11.');
  if (!(q.leaveDays >= 0 && q.noticeDays >= 0 && q.years >= 0 && q.years <= 60)) {
    return message('Enter days and years as plain numbers.');
  }
  if (!(q.otherDues >= 0 && q.otherDeductions >= 0)) {
    return message('Enter other dues and deductions as plain amounts, like 15,000.');
  }

  const s = settle({ ...q, gross, basic });
  const row = (label: string, note: string, amount: number, minus = false) =>
    amount < 0.5
      ? ''
      : `<li class="flex items-baseline gap-3 py-2">
        <span class="min-w-0 flex-1 text-ink-2">${label} <span class="text-xs text-ink-3">${note}</span></span>
        <span class="font-medium whitespace-nowrap tabular-nums text-ink">${minus ? '−' : ''}${formatRupees(amount)}</span>
      </li>`;
  const rows = [
    row('Salary', `${q.daysWorked} of ${days(q.daysInMonth)}`, s.salary),
    row('Unused leave', days(q.leaveDays), s.leave),
    row('Gratuity', 'tax-free', s.gratuity),
    row('Bonus and other dues', '', s.otherDues),
    row('Provident fund', 'goes to your PF account', s.pf, true),
    row('Notice not served', days(q.noticeDays), s.notice, true),
    row('Other deductions', '', s.otherDeductions, true),
  ].join('');

  const notes: string[] = [];
  if (!s.gratuityEligible) {
    const n = s.gratuityMinimumYears;
    notes.push(
      `No gratuity yet: it starts after ${n} year${n === 1 ? '' : 's'} of service. <a href="/gratuity-calculator" class="${LINK}">Gratuity rules</a>.`,
    );
  }
  if (s.overDeductionLimit) {
    notes.push(
      'These deductions come to more than half of the salary due. The Code on Wages caps deductions from wages at half, so ask HR how they worked them out.',
    );
  }

  const owed = s.net < 0;
  const taxFree = s.leaveTaxFree + s.gratuity;
  return `<p class="text-sm font-medium text-ink-2">${owed ? 'You would owe your employer about' : 'Your settlement comes to about'}</p>
    <p class="mt-2 text-figure font-semibold tabular-nums ${owed ? 'text-negative' : 'text-ink'}">${formatRupees(Math.abs(s.net))}</p>
    <p class="mt-2 text-sm text-ink-2">Before income tax. ${formatRupees(s.taxable)} of the dues counts as salary for the year${
      taxFree >= 0.5 ? `, and ${formatRupees(taxFree)} is tax-free` : ''
    }.</p>
    <ul class="mt-5 divide-y divide-line text-sm">${rows}</ul>
    ${notes.map((n) => `<p class="callout mt-5 p-3 text-sm text-ink-2">${n}</p>`).join('')}`;
}
