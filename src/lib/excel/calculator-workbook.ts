/**
 * The downloadable CTC calculator: an Excel file that does the whole calculation itself, in plain
 * formulas anyone can read, change and copy. No macros, and only functions that Excel, Google
 * Sheets and LibreOffice share.
 *
 *   Calculator    one salary: details on the left, the breakup and both tax regimes on the right
 *   Salary list   the same calculation for up to 100 people, one row each
 *   Workings      every step between the two sides of the Calculator sheet
 *   Rates         the slabs, limits and professional tax tables the formulas read
 *
 * All rates come from src/lib/tax, and every formula is stored with the result the site's own
 * engine gives, so previews that cannot calculate still show the right figures. The tests compare
 * the two.
 */

import ExcelJS from 'exceljs';
import { SITE } from '../../config/site';
import { calculate, type CalculatorInput } from '../tax/calculate';
import { DEFAULT_INPUT } from '../tax/defaults';
import { DEDUCTION_CAPS, EMPLOYER_CONTRIBUTION_PERQUISITE_LIMIT } from '../tax/deductions';
import { ESI } from '../tax/esi';
import { GRATUITY } from '../tax/gratuity';
import { HRA_FIFTY_PERCENT_CITIES } from '../tax/hra';
import { computeIncomeTax } from '../tax/income-tax';
import { computeProfessionalTax, STATES } from '../tax/professional-tax';
import { CEILING_BY_MONTH, EPF } from '../tax/provident-fund';
import {
  CESS_RATE,
  NEW_REGIME_SLABS,
  OLD_REGIME_SLABS,
  REBATE,
  STANDARD_DEDUCTION,
  SURCHARGE,
  TAX_YEAR,
  type Regime,
  type Slab,
} from '../tax/rates';
import {
  box,
  captions,
  FONT,
  HEADER,
  INDIAN,
  LINK,
  NOTE,
  put,
  RESULT,
  thin,
  title,
} from './sheet-style';

/** The file's address on the site and its name once downloaded. */
export const CALCULATOR_FILE = `ctc-calculator-${TAX_YEAR}.xlsx`;
/** How many people the Salary list sheet has formulas for. */
export const LIST_ROWS = 100;

/** Cells to fill in, and the in-hand rows. */
const INPUT = RESULT;
const IN_HAND = 'FFD9EAD3';
const WARNING = 'FFCC0000';
const PERCENT = '0.00%';

const f = (formula: string, result: number | string): ExcelJS.CellFormulaValue => ({
  formula,
  result,
});

/* Rates ------------------------------------------------------------------------------------- */

/** Rows are the stretches of the year's PF ceiling each option uses, as shares of the year. */
export interface PfOption {
  label: string;
  low: number;
  high: number;
  full: number;
}

/** The part of the tax year at the new ceiling, day-weighted, as the site's engine has it. */
const SHARE_AT_NEW_CEILING =
  (CEILING_BY_MONTH.reduce((a, b) => a + b, 0) / 12 - EPF.previousWageCeiling) /
  (EPF.wageCeiling - EPF.previousWageCeiling);

export const PF_OPTIONS: readonly PfOption[] = [
  {
    label: `Wage ceiling, ${TAX_YEAR} average`,
    low: 1 - SHARE_AT_NEW_CEILING,
    high: SHARE_AT_NEW_CEILING,
    full: 0,
  },
  { label: 'Wage ceiling, ₹25,000 all year', low: 0, high: 1, full: 0 },
  { label: 'Full wages, no ceiling', low: 0, high: 0, full: 1 },
  { label: 'No PF', low: 0, high: 0, full: 0 },
];

export interface PtBand {
  /** Monthly pay from which the amount applies, to the paisa. */
  from: number;
  annual: number;
}

export interface PtState {
  label: string;
  code: string;
  city?: string;
  /** The state counts variable pay when it picks the slab. */
  countsVariable: boolean;
  known: boolean;
  bands: PtBand[];
}

/** The two whose schedules look at more than regular pay (see src/lib/tax/professional-tax.ts). */
const COUNTS_VARIABLE = new Set(['KA', 'PB']);
/** Every published slab lies below this monthly pay. */
const HIGHEST_SLAB = 1_20_000;

function ptAnnual(code: string, city: string | undefined, monthly: number): number {
  return computeProfessionalTax(code, {
    monthlyGross: monthly,
    annualBonus: 0,
    age: DEFAULT_INPUT.age,
    category: 'men',
    liableToIncomeTax: monthly * 12 > OLD_REGIME_SLABS.below60[0].upTo,
    city,
  }).annual;
}

/** Reads a state's yearly slabs off the engine, finding each boundary to the paisa. */
function ptBands(code: string, city?: string): PtBand[] {
  const bands: PtBand[] = [{ from: 0, annual: 0 }];
  const at = (paise: number) => ptAnnual(code, city, paise / 100);
  const STEP = 250_00;
  for (let paise = 0; paise < HIGHEST_SLAB * 100; paise += STEP) {
    let low = paise;
    const end = paise + STEP;
    while (at(low) !== at(end)) {
      // The first change between low and end; a step this small never hides two.
      let a = low;
      let b = end;
      const before = at(low);
      while (b - a > 1) {
        const middle = Math.floor((a + b) / 2);
        if (at(middle) === before) a = middle;
        else b = middle;
      }
      bands.push({ from: b / 100, annual: at(b) });
      low = b;
    }
  }
  return bands;
}

export function ptStates(): PtState[] {
  return STATES.flatMap((state): PtState[] => {
    const common = { code: state.code, countsVariable: COUNTS_VARIABLE.has(state.code) };
    // Tamil Nadu leaves the rate to each town, and only Chennai's is verified.
    if (state.code === 'TN') {
      return [
        {
          ...common,
          label: 'Tamil Nadu (Chennai)',
          city: 'Chennai',
          known: true,
          bands: ptBands('TN', 'Chennai'),
        },
        {
          ...common,
          label: 'Tamil Nadu (other towns)',
          known: false,
          bands: [{ from: 0, annual: 0 }],
        },
      ];
    }
    const known = state.pt !== 'unverified';
    return [
      {
        ...common,
        label: state.name,
        known,
        bands: state.pt === 'verified' ? ptBands(state.code) : [{ from: 0, annual: 0 }],
      },
    ];
  });
}

const cellBox = { border: box(thin) };

function heading(ws: ExcelJS.Worksheet, ref: string, text: string, size = 14) {
  put(ws, ref, text, { bold: true, size }).alignment = { vertical: 'middle' };
}

function note(ws: ExcelJS.Worksheet, range: string, text: string, lines: number) {
  const [first] = range.split(':');
  if (range.includes(':')) ws.mergeCells(range);
  put(ws, first, text, { size: 9, color: NOTE, wrap: true }).alignment = {
    vertical: 'top',
    wrapText: true,
  };
  ws.getRow(Number(first.replace(/\D/g, ''))).height = lines * 12.5 + 3;
}

/** Tax and surcharge, before cess, at one income: what marginal relief measures from. */
const beforeCess = (regime: Regime, income: number) => {
  const tax = computeIncomeTax(regime, income);
  return tax.taxAfterRebate + tax.surcharge;
};

function ratesSheet(wb: ExcelJS.Workbook, states: readonly PtState[]) {
  const ws = wb.addWorksheet('Rates', { properties: { defaultRowHeight: 17 } });
  ws.columns = [3, 43, 16, 24, 16, 24, 4, 38, 20, 16, 16, 4, 38, 20, 16].map((width) => ({
    width,
  }));
  const name = (range: string, text: string) => wb.definedNames.add(`Rates!${range}`, text);
  const list = (column: string, from: number, to: number) => `$${column}$${from}:$${column}$${to}`;

  heading(ws, 'B1', `Rates for ${SITE.taxYearLabel}`);
  ws.getRow(1).height = 26;

  let row = 3;
  const slabs = (heading: string, table: readonly Slab[], prefix: string) => {
    const columns = ['B', 'C', 'D'];
    title(ws, row, heading, columns);
    captions(ws, ++row, ['Income above (₹)', 'Tax rate', 'Added to the rate below'], columns);
    const first = row + 1;
    table.forEach(({ rate }, i) => {
      row += 1;
      const below = table[i - 1];
      put(ws, `B${row}`, below?.upTo ?? 0, { ...cellBox, align: 'right' });
      put(ws, `C${row}`, rate, { ...cellBox, align: 'right' }).numFmt = '0%';
      const step = i === 0 ? f(`C${row}`, rate) : f(`C${row}-C${row - 1}`, rate - below.rate);
      put(ws, `D${row}`, step, { ...cellBox, align: 'right' }).numFmt = '0%';
    });
    name(list('B', first, row), `${prefix}From`);
    name(list('D', first, row), `${prefix}Step`);
    row += 2;
  };
  slabs('New regime', NEW_REGIME_SLABS, 'New');
  slabs('Old regime, under 60', OLD_REGIME_SLABS.below60, 'Old');

  // Surcharge, with what is payable at each threshold so that marginal relief can be worked out.
  const surcharge = ['B', 'C', 'D', 'E', 'F'];
  title(ws, row, 'Surcharge', surcharge);
  captions(
    ws,
    ++row,
    [
      'Income above (₹)',
      'New regime',
      'New: tax at this income',
      'Old regime',
      'Old: tax at this income',
    ],
    surcharge,
  );
  const tiers = [0, ...SURCHARGE.old.map((tier) => tier.above)];
  const first = row + 1;
  for (const above of tiers) {
    row += 1;
    put(ws, `B${row}`, above, { ...cellBox, align: 'right' });
    for (const [regime, rateColumn, taxColumn, prefix] of [
      ['new', 'C', 'D', 'New'],
      ['old', 'E', 'F', 'Old'],
    ] as const) {
      const rate = SURCHARGE[regime].findLast((tier) => above >= tier.above)?.rate ?? 0;
      put(ws, `${rateColumn}${row}`, rate, { ...cellBox, align: 'right' }).numFmt = '0%';
      const slabTax = `SUMPRODUCT((B${row}>${prefix}From)*(B${row}-${prefix}From)*${prefix}Step)`;
      const value =
        above === 0
          ? 0
          : f(
              `MIN(${slabTax}*(1+${rateColumn}${row - 1}),${taxColumn}${row - 1}+B${row}-B${row - 1})`,
              beforeCess(regime, above),
            );
      put(ws, `${taxColumn}${row}`, value, { ...cellBox, align: 'right' });
    }
  }
  name(list('B', first, row), 'SurchargeFrom');
  name(list('C', first, row), 'NewSurcharge');
  name(list('D', first, row), 'NewSurchargeTax');
  name(list('E', first, row), 'OldSurcharge');
  name(list('F', first, row), 'OldSurchargeTax');
  row += 2;

  const pair = ['B', 'C'];
  title(ws, row, 'Limits and rates', pair);
  const single = (text: string, value: ExcelJS.CellValue, id: string, format?: string) => {
    row += 1;
    put(ws, `B${row}`, text, cellBox);
    const cell = put(ws, `C${row}`, value, { ...cellBox, align: 'right' });
    if (format) cell.numFmt = format;
    name(`$C$${row}`, id);
  };
  single('Standard deduction, new regime', STANDARD_DEDUCTION.new, 'NewStandard');
  single('Standard deduction, old regime', STANDARD_DEDUCTION.old, 'OldStandard');
  single('No tax up to this income, new regime', REBATE.new.incomeLimit, 'NewRebateLimit');
  single('Largest rebate, new regime', REBATE.new.maxRebate, 'NewRebate');
  single('No tax up to this income, old regime', REBATE.old.incomeLimit, 'OldRebateLimit');
  single('Largest rebate, old regime', REBATE.old.maxRebate, 'OldRebate');
  single('Health and education cess', CESS_RATE, 'CessRate', '0%');
  single('PF, each share', EPF.employeeRate, 'PfRate', '0%');
  single('PF wage ceiling until 16 Sep 2026', EPF.previousWageCeiling, 'PfCeilingBefore');
  single('PF wage ceiling from 17 Sep 2026', EPF.wageCeiling, 'PfCeilingNow');
  single('ESI wage ceiling', ESI.wageCeiling, 'EsiCeiling');
  single('ESI, employee share', ESI.employeeRate, 'EsiEmployeeRate', PERCENT);
  single('ESI, employer share', ESI.employerRate, 'EsiEmployerRate', PERCENT);
  const { daysPerYear, workingDaysPerMonth } = GRATUITY;
  single(
    `Gratuity, share of a month's wages (${daysPerYear}/${workingDaysPerMonth}/12)`,
    f(`${daysPerYear}/${workingDaysPerMonth}/12`, daysPerYear / workingDaysPerMonth / 12),
    'GratuityRate',
    PERCENT,
  );
  single(
    'Employer PF free of tax, a year',
    EMPLOYER_CONTRIBUTION_PERQUISITE_LIMIT,
    'EmployerPfLimit',
  );
  single('80C limit (now section 123)', DEDUCTION_CAPS.sec80C, 'InvestmentLimit');
  single('80CCD(1B) limit, own extra NPS', DEDUCTION_CAPS.nps80CCD1B, 'NpsLimit');
  single(
    '80D limit, you and your parents under 60',
    DEDUCTION_CAPS.healthInsuranceSelf + DEDUCTION_CAPS.healthInsuranceParents,
    'HealthLimit',
  );
  single('Home loan interest limit', DEDUCTION_CAPS.selfOccupiedInterest, 'HomeLoanLimit');
  row += 2;

  const options = ['B', 'C', 'D', 'E'];
  title(ws, row, 'PF options: share of the year on each base', options);
  captions(ws, ++row, ['Option', '₹15,000', '₹25,000', 'Full wages'], options);
  const firstOption = row + 1;
  for (const option of PF_OPTIONS) {
    row += 1;
    put(ws, `B${row}`, option.label, cellBox);
    for (const [column, value] of [
      ['C', option.low],
      ['D', option.high],
      ['E', option.full],
    ] as const)
      put(ws, `${column}${row}`, value, { ...cellBox, align: 'right' }).numFmt = PERCENT;
  }
  name(list('B', firstOption, row), 'PfOptions');
  name(list('C', firstOption, row), 'PfOptionLow');
  name(list('D', firstOption, row), 'PfOptionHigh');
  name(list('E', firstOption, row), 'PfOptionFull');

  // Professional tax: one row per slab, with the change from the slab below, so that one
  // SUMPRODUCT over the state's rows gives the year's tax.
  const pt = ['H', 'I', 'J', 'K'];
  title(
    ws,
    3,
    'Professional tax, men under 60 (West Bengal: average of its two tables this year)',
    pt,
  );
  captions(ws, 4, ['State', 'Monthly pay from (₹)', 'Tax a year (₹)', 'Change (₹)'], pt);
  let line = 4;
  for (const state of states) {
    state.bands.forEach((entry, i) => {
      line += 1;
      put(ws, `H${line}`, state.label, cellBox);
      const from = put(ws, `I${line}`, entry.from, { ...cellBox, align: 'right' });
      if (!Number.isInteger(entry.from)) from.numFmt = '##,##0.00';
      put(ws, `J${line}`, entry.annual, { ...cellBox, align: 'right' });
      const change =
        i === 0
          ? f(`J${line}`, entry.annual)
          : f(`J${line}-J${line - 1}`, entry.annual - state.bands[i - 1].annual);
      put(ws, `K${line}`, change, { ...cellBox, align: 'right' });
    });
  }
  name(list('H', 5, line), 'PtState');
  name(list('I', 5, line), 'PtFrom');
  name(list('K', 5, line), 'PtChange');

  const places = ['M', 'N', 'O'];
  title(ws, 3, 'States', places);
  captions(ws, 4, ['State', 'Counts variable pay', 'Rate known'], places);
  states.forEach((state, i) => {
    put(ws, `M${5 + i}`, state.label, cellBox);
    put(ws, `N${5 + i}`, state.countsVariable ? 1 : 0, { ...cellBox, align: 'center' });
    put(ws, `O${5 + i}`, state.known ? 1 : 0, { ...cellBox, align: 'center' });
  });
  const last = 4 + states.length;
  name(list('M', 5, last), 'States');
  name(list('N', 5, last), 'StateCountsVariable');
  name(list('O', 5, last), 'StateKnown');
}

/* Formulas shared by the Workings and Salary list sheets ------------------------------------- */

const slabTax = (regime: 'New' | 'Old', income: string) =>
  `SUMPRODUCT((${income}>${regime}From)*(${income}-${regime}From)*${regime}Step)`;

/** New regime: nothing up to the limit, and never more than the income above it. */
const newAfterRebate = (tax: string, income: string) =>
  `IF(${income}<=NewRebateLimit,${tax}-MIN(${tax},NewRebate),MIN(${tax},${income}-NewRebateLimit))`;

/** Surcharge with marginal relief, then cess. */
const withSurchargeAndCess = (regime: 'New' | 'Old', tax: string, income: string) =>
  `MIN(${tax}*(1+LOOKUP(${income},SurchargeFrom,${regime}Surcharge)),LOOKUP(${income},SurchargeFrom,${regime}SurchargeTax)+${income}-LOOKUP(${income},SurchargeFrom))*(1+CessRate)`;

const pfBase = (wages: string) =>
  `PfLow*MIN(${wages},PfCeilingBefore)+PfHigh*MIN(${wages},PfCeilingNow)+PfFull*${wages}`;

const employerEsi = (wages: string) => `IF(${wages}<=EsiCeiling,${wages}*EsiEmployerRate,0)`;

/**
 * One pass at Labour Code wages: basic, or half of all remuneration when that is more. The total
 * depends on PF, ESI and gratuity, which depend on wages, so it is repeated until it settles. Each
 * pass leaves at most 6% of the last one's error.
 */
const nextWages = (basic: string, fixed: string, wages: string) =>
  `MAX(${basic},(${fixed}-GratuityInside*GratuityRate*${wages}-${employerEsi(wages)}+(1-PfInside)*PfRate*(${pfBase(wages)}))/2)`;
const PASSES = 5;

const professionalTax = (pay: string) =>
  `IF(KnownProfTax<>"",KnownProfTax,SUMPRODUCT((PtState=State)*(PtFrom<=${pay})*PtChange))`;

/** The same passes in numbers, for the stored results. */
function wagePasses(input: CalculatorInput, option: PfOption): number[] {
  const share = (c: { unit: string; value: number }) => c.value / 100;
  const ctc = input.ctc / 12;
  const basic = ctc * share(input.basic);
  const fixed = ctc * (1 - share(input.variable));
  const gratuityRate = GRATUITY.daysPerYear / GRATUITY.workingDaysPerMonth / 12;
  const passes = [Math.max(basic, fixed / 2)];
  for (let i = 0; i < PASSES; i++) {
    const w = passes[i];
    const base =
      option.low * Math.min(w, EPF.previousWageCeiling) +
      option.high * Math.min(w, EPF.wageCeiling) +
      option.full * w;
    passes.push(
      Math.max(
        basic,
        (fixed -
          (input.gratuityInCtc ? gratuityRate * w : 0) -
          (w <= ESI.wageCeiling ? w * ESI.employerRate : 0) +
          (input.employerPfInCtc ? 0 : EPF.employerRate * base)) /
          2,
      ),
    );
  }
  return passes;
}

/* Workings ---------------------------------------------------------------------------------- */

function workingsSheet(wb: ExcelJS.Workbook, input: CalculatorInput, state: PtState) {
  const ws = wb.addWorksheet('Workings', { properties: { defaultRowHeight: 17 } });
  ws.columns = [{ width: 3 }, { width: 46 }, { width: 18 }, { width: 86 }];
  heading(ws, 'B1', 'How the Calculator sheet gets its figures');
  ws.getRow(1).height = 26;

  const result = calculate(input);
  const option = PF_OPTIONS[0];
  const a = result.structure.annual;
  const { new: fresh, old } = result.regimes;
  const passes = wagePasses(input, option);
  const wages = result.structure.wages.wages;
  const { pf, esi } = result.structure;

  let row = 2;
  const section = (text: string) => {
    row += 1;
    title(ws, row, text, ['B', 'C', 'D']);
  };
  const step = (
    text: string,
    id: string,
    formula: string,
    value: number,
    why: string,
    format?: string,
  ) => {
    row += 1;
    put(ws, `B${row}`, text, cellBox);
    const cell = put(ws, `C${row}`, f(formula, value), { ...cellBox, align: 'right' });
    if (format) cell.numFmt = format;
    put(ws, `D${row}`, why, { ...cellBox, color: NOTE, size: 9 });
    wb.definedNames.add(`Workings!$C$${row}`, id);
  };

  section('Your choices as numbers');
  const share = (id: 'low' | 'high' | 'full', range: string) =>
    [`INDEX(${range},MATCH(PfChoice,PfOptions,0))`, option[id]] as const;
  step(
    'PF on the ₹15,000 ceiling',
    'PfLow',
    ...share('low', 'PfOptionLow'),
    'Share of the year, from the Rates sheet',
    PERCENT,
  );
  step(
    'PF on the ₹25,000 ceiling',
    'PfHigh',
    ...share('high', 'PfOptionHigh'),
    'Share of the year',
    PERCENT,
  );
  step(
    'PF on full wages',
    'PfFull',
    ...share('full', 'PfOptionFull'),
    'Share of the year',
    PERCENT,
  );
  step(
    'Employer PF inside the CTC',
    'PfInside',
    'IF(PfInCtc="Yes",1,0)',
    input.employerPfInCtc ? 1 : 0,
    '1 for yes, 0 for no',
  );
  step(
    'Gratuity inside the CTC',
    'GratuityInside',
    'IF(GratuityInCtc="Yes",1,0)',
    input.gratuityInCtc ? 1 : 0,
    '1 for yes, 0 for no',
  );

  section('Pay for a month');
  step(
    'CTC less variable pay',
    'FixedCost',
    'YearlyCtc*(1-VariableShare)/12',
    (a.ctcComponents - a.variable) / 12,
    'What the employer spends on you each month',
  );
  step(
    'Variable pay',
    'VariablePay',
    'YearlyCtc*VariableShare/12',
    a.variable / 12,
    'Paid separately, if earned',
  );
  step('Basic pay', 'BasicPay', 'YearlyCtc*BasicShare/12', a.basic / 12, '');
  step('HRA', 'HraPay', 'BasicPay*HraShare', a.hra / 12, '');
  step(
    'Wages, first estimate',
    'WagesA',
    'MAX(BasicPay,FixedCost/2)',
    passes[0],
    'Labour Codes: wages are basic pay, or half of all pay when that is more',
  );
  const ids = ['WagesA', 'WagesB', 'WagesC', 'WagesD', 'WagesE'];
  ids.forEach((previous, i) => {
    const last = i === ids.length - 1;
    step(
      last ? 'Wages for PF, ESI and gratuity' : `Wages, estimate ${i + 2}`,
      last ? 'Wages' : ids[i + 1],
      nextWages('BasicPay', 'FixedCost', previous),
      last ? wages : passes[i + 1],
      last
        ? 'Settled to well under a rupee'
        : 'PF, ESI and gratuity change the total, so it is worked out again',
    );
  });
  step(
    'Wages PF is charged on',
    'PfWages',
    pfBase('Wages'),
    pf.contributionWage,
    'After the ceiling',
  );
  step('Your PF', 'PfEmployee', 'PfRate*PfWages', pf.employee, '12%');
  step(
    "Employer's PF",
    'PfEmployer',
    'PfRate*PfWages',
    pf.employerTotal,
    '12%, of which 8.33% on wages up to the ceiling goes to the pension scheme',
  );
  step(
    'Your ESI',
    'EsiEmployee',
    'IF(Wages<=EsiCeiling,Wages*EsiEmployeeRate,0)',
    esi.employee,
    'Only when wages are within the ESI ceiling',
  );
  step("Employer's ESI", 'EsiEmployer', employerEsi('Wages'), esi.employer, '');
  step(
    'Gratuity set aside',
    'GratuityPay',
    'Wages*GratuityRate',
    a.gratuity / 12,
    "15 days' wages for each year of service",
  );
  step(
    'Special allowance',
    'SpecialPay',
    'FixedCost-BasicPay-HraPay-PfInside*PfEmployer-EsiEmployer-GratuityInside*GratuityPay',
    a.special / 12,
    'Whatever is left of the CTC',
  );
  step('Gross salary', 'GrossPay', 'BasicPay+HraPay+SpecialPay', a.grossFixed / 12, '');
  step(
    'Pay the professional tax slab is picked by',
    'ProfTaxPay',
    'GrossPay+INDEX(StateCountsVariable,MATCH(State,States,0))*VariablePay',
    a.grossFixed / 12 + (state.countsVariable ? a.variable / 12 : 0),
    'Karnataka and Punjab also count variable pay',
  );
  step(
    'Professional tax, a year',
    'ProfTax',
    professionalTax('ProfTaxPay'),
    result.professionalTax.annual,
    'The amount you typed, or the state table on the Rates sheet',
  );

  section('Income tax for the year, new regime');
  step(
    'Salary for tax',
    'TaxSalary',
    '12*(GrossPay+VariablePay)+MAX(0,12*PfEmployer-EmployerPfLimit)',
    fresh.grossSalary,
    'Employer PF above ₹7,50,000 a year is taxed as salary',
  );
  step(
    'Taxable income',
    'NewIncome',
    'MAX(0,TaxSalary-NewStandard)',
    fresh.taxableIncome,
    'After the standard deduction on the Rates sheet',
  );
  step('Tax by slabs', 'NewSlabTax', slabTax('New', 'NewIncome'), fresh.tax.slabTax, '');
  step(
    'Tax after the rebate',
    'NewAfterRebate',
    newAfterRebate('NewSlabTax', 'NewIncome'),
    fresh.tax.taxAfterRebate,
    'Nothing up to ₹12 lakh; just above it, never more than the income over ₹12 lakh',
  );
  step(
    'Tax with surcharge and cess',
    'NewTax',
    withSurchargeAndCess('New', 'NewAfterRebate', 'NewIncome'),
    fresh.tax.totalTax,
    '4% cess, and a surcharge above ₹50 lakh with marginal relief',
  );

  section('Income tax for the year, old regime');
  step(
    'HRA exempt from tax',
    'HraExempt',
    'IF(MonthlyRent>0,MAX(0,MIN(12*HraPay,12*MonthlyRent-10%*12*BasicPay,IF(HraCity="Yes",50%,40%)*12*BasicPay)),0)',
    old.hraExemption?.exemption ?? 0,
    'The least of HRA, rent less 10% of basic, and 50% (or 40%) of basic',
  );
  step(
    '80C investments and your PF',
    'InvestmentsAllowed',
    'MIN(InvestmentLimit,Investments+12*PfEmployee)',
    old.sec80C?.allowed ?? 0,
    'Up to ₹1,50,000 together',
  );
  step(
    'Other deductions',
    'OtherAllowed',
    'MIN(HealthLimit,HealthPremium)+MIN(HomeLoanLimit,HomeLoanInterest)+MIN(NpsLimit,OwnNps)',
    0,
    'Health insurance, home loan interest and your own extra NPS, each within its limit',
  );
  step(
    'Taxable income',
    'OldIncome',
    'MAX(0,TaxSalary-OldStandard-HraExempt-ProfTax-InvestmentsAllowed-OtherAllowed)',
    old.taxableIncome,
    'After the standard deduction, professional tax and the deductions above',
  );
  step('Tax by slabs', 'OldSlabTax', slabTax('Old', 'OldIncome'), old.tax.slabTax, '');
  step(
    'Tax after the rebate',
    'OldAfterRebate',
    'IF(OldIncome<=OldRebateLimit,OldSlabTax-MIN(OldSlabTax,OldRebate),OldSlabTax)',
    old.tax.taxAfterRebate,
    'Nothing up to ₹5 lakh',
  );
  step(
    'Tax with surcharge and cess',
    'OldTax',
    withSurchargeAndCess('Old', 'OldAfterRebate', 'OldIncome'),
    old.tax.totalTax,
    '',
  );
}

/* Calculator -------------------------------------------------------------------------------- */

function calculatorSheet(wb: ExcelJS.Workbook, input: CalculatorInput, state: PtState) {
  const ws = wb.addWorksheet('Calculator', {
    properties: { defaultRowHeight: 19 },
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });
  ws.columns = [3, 40, 30, 4, 38, 20, 20].map((width) => ({ width }));

  heading(ws, 'B1', `CTC to In-Hand Salary Calculator, ${SITE.shortYearLabel}`, 15);
  ws.getRow(1).height = 28;
  put(ws, 'B2', 'Fill in the yellow cells. Everything else works itself out.', {
    color: NOTE,
  }).alignment = {
    vertical: 'middle',
  };

  /* Left: what you fill in. */
  const left = ['B', 'C'];
  const field = (
    row: number,
    text: string,
    value: ExcelJS.CellValue,
    id: string,
    format?: string,
  ) => {
    put(ws, `B${row}`, text, cellBox);
    const cell = put(ws, `C${row}`, value, { ...cellBox, fill: INPUT, align: 'right' });
    if (format) cell.numFmt = format;
    wb.definedNames.add(`Calculator!$C$${row}`, id);
    return cell;
  };
  const choose = (cell: ExcelJS.Cell, source: string) => {
    cell.dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [source],
      showErrorMessage: true,
      errorTitle: 'Pick from the list',
      error: 'Choose one of the options in the list.',
    };
  };
  const limit = (cell: ExcelJS.Cell, max: number, error: string) => {
    cell.dataValidation = {
      type: 'decimal',
      operator: 'between',
      allowBlank: true,
      formulae: [0, max],
      showErrorMessage: true,
      errorTitle: 'Check this number',
      error,
    };
  };
  const RUPEES = 1_000_00_00_000;
  const amount = (cell: ExcelJS.Cell) =>
    limit(cell, RUPEES, 'Type a rupee amount, without commas or words.');
  const percent = (cell: ExcelJS.Cell) => limit(cell, 1, 'Type a percentage between 0% and 100%.');
  const yesNo = (cell: ExcelJS.Cell) => choose(cell, '"Yes,No"');
  const yes = (on: boolean) => (on ? 'Yes' : 'No');

  title(ws, 4, 'Your offer', left);
  amount(field(5, 'CTC per year, no joining bonus (₹)', input.ctc, 'YearlyCtc'));
  percent(field(6, 'Basic pay, % of CTC', input.basic.value / 100, 'BasicShare', '0.0%'));
  percent(field(7, 'HRA, % of basic', input.hra.value / 100, 'HraShare', '0.0%'));
  percent(field(8, 'Variable pay, % of CTC', input.variable.value / 100, 'VariableShare', '0.0%'));
  choose(field(9, 'PF is worked out on', PF_OPTIONS[0].label, 'PfChoice'), 'PfOptions');
  yesNo(field(10, 'Employer PF is inside the CTC', yes(input.employerPfInCtc), 'PfInCtc'));
  yesNo(field(11, 'Gratuity is inside the CTC', yes(input.gratuityInCtc), 'GratuityInCtc'));
  choose(field(12, 'State you work in', state.label, 'State'), 'States');
  amount(field(13, 'Professional tax a year, if you know it (₹)', null, 'KnownProfTax', INDIAN));

  title(ws, 15, 'Only for the old tax regime', left);
  amount(field(16, 'Rent you pay a month (₹)', 0, 'MonthlyRent'));
  yesNo(field(17, 'You live in one of the 8 HRA cities*', 'Yes', 'HraCity'));
  amount(field(18, '80C investments a year, besides PF (₹)', 0, 'Investments'));
  amount(field(19, 'Health insurance a year, you + parents (₹)', 0, 'HealthPremium'));
  amount(field(20, 'Home loan interest a year (₹)', 0, 'HomeLoanInterest'));
  amount(field(21, 'Your own extra NPS a year (₹)', 0, 'OwnNps'));

  /* Right: the answer. */
  const result = calculate(input);
  const a = result.structure.annual;
  const { pf, esi } = result.structure;
  const best = result.regimes[result.better];
  const right = ['E', 'F', 'G'];
  const line = (
    row: number,
    text: ExcelJS.CellValue,
    [month, year]: [ExcelJS.CellFormulaValue, ExcelJS.CellFormulaValue],
    { bold = false, fill }: { bold?: boolean; fill?: string } = {},
  ) => {
    put(ws, `E${row}`, text, { ...cellBox, bold, fill }).numFmt = 'General';
    put(ws, `F${row}`, month, { ...cellBox, bold, fill, align: 'right' });
    put(ws, `G${row}`, year, { ...cellBox, bold, fill, align: 'right' });
  };
  /** A monthly figure from the Workings sheet, and twelve of them. */
  const monthly = (row: number, text: string, formula: string, value: number) =>
    line(row, text, [f(formula, value), f(`F${row}*12`, value * 12)]);
  const total = (row: number, text: string, from: number, to: number, value: number) =>
    line(row, text, [f(`SUM(F${from}:F${to})`, value), f(`SUM(G${from}:G${to})`, value * 12)], {
      bold: true,
    });

  title(ws, 4, 'Salary breakup', right);
  captions(ws, 5, ['Component', 'Per month (₹)', 'Per year (₹)'], right);
  monthly(6, 'Basic pay', 'BasicPay', a.basic / 12);
  monthly(7, 'House rent allowance (HRA)', 'HraPay', a.hra / 12);
  monthly(8, 'Special allowance', 'SpecialPay', a.special / 12);
  total(9, 'Gross salary (A)', 6, 8, a.grossFixed / 12);
  monthly(10, 'Provident fund, your share', 'PfEmployee', pf.employee);
  monthly(11, 'ESI, your share', 'EsiEmployee', esi.employee);
  const pt = result.professionalTax.annual;
  line(12, 'Professional tax', [f('G12/12', pt / 12), f('ProfTax', pt)]);
  const tax = best.tax.totalTax;
  line(13, 'Income tax, the lower regime', [f('G13/12', tax / 12), f('MIN(NewTax,OldTax)', tax)]);
  const deducted = pf.employee + esi.employee + (pt + tax) / 12;
  total(14, 'Total deductions (B)', 10, 13, deducted);
  const inHand = a.grossFixed / 12 - deducted;
  line(15, 'In-hand salary (A − B)', [f('F9-F14', inHand), f('G9-G14', inHand * 12)], {
    bold: true,
    fill: IN_HAND,
  });
  ws.mergeCells('E16:G16');
  put(
    ws,
    'E16',
    f(
      'IF(SUMPRODUCT((PfOptions=PfChoice)*1)*SUMPRODUCT((States=State)*1)=0,"Pick a PF option and a state from the lists in the yellow cells.",IF(SpecialPay<-1,"Basic, HRA and the employer costs come to more than the CTC. Lower the basic or HRA percentage.",IF(AND(KnownProfTax="",INDEX(StateKnown,MATCH(State,States,0))=0),"We have no verified professional tax rate for this state. Add up a year of payslips and type the total (never above ₹2,500).","")))',
      '',
    ),
    { size: 9, color: WARNING, wrap: true },
  );
  ws.getRow(16).height = 26;

  title(ws, 17, 'The rest of the CTC', right);
  captions(ws, 18, ['Component', 'Per month (₹)', 'Per year (₹)'], right);
  monthly(19, 'Variable pay (its tax is counted above)', 'VariablePay', a.variable / 12);
  monthly(20, 'Employer PF', 'PfInside*PfEmployer', input.employerPfInCtc ? pf.employerTotal : 0);
  monthly(21, 'Employer ESI', 'EsiEmployer', esi.employer);
  monthly(22, 'Gratuity', 'GratuityInside*GratuityPay', input.gratuityInCtc ? a.gratuity / 12 : 0);
  line(
    23,
    'Total CTC (with gross salary)',
    [f('F9+SUM(F19:F22)', a.ctcComponents / 12), f('G9+SUM(G19:G22)', a.ctcComponents)],
    { bold: true },
  );

  title(ws, 25, 'New vs old tax regime', right);
  captions(ws, 26, ['Regime', 'Tax per year (₹)', 'In-hand per month (₹)'], right);
  const others = a.grossFixed / 12 - pf.employee - esi.employee - pt / 12;
  (['new', 'old'] as const).forEach((regime, i) => {
    const row = 27 + i;
    const id = regime === 'new' ? 'NewTax' : 'OldTax';
    const other = regime === 'new' ? 'OldTax' : 'NewTax';
    const label = regime === 'new' ? 'New regime' : 'Old regime';
    const value = result.regimes[regime].tax.totalTax;
    const lower = value < result.regimes[regime === 'new' ? 'old' : 'new'].tax.totalTax;
    line(
      row,
      f(
        `IF(${id}<${other},"${label} (lower tax)","${label}")`,
        lower ? `${label} (lower tax)` : label,
      ),
      [f(id, value), f(`F9-SUM(F10:F12)-${id}/12`, others - value / 12)],
    );
  });

  /* Notes under the inputs. */
  note(
    ws,
    'B23:C23',
    `*${HRA_FIFTY_PERCENT_CITIES.slice(0, -1).join(', ')} and ${HRA_FIFTY_PERCENT_CITIES.at(-1)}.`,
    1,
  );
  note(ws, 'B24:C24', 'The PF ceiling was ₹15,000 until 16 September 2026 and is ₹25,000 now.', 1);
  note(ws, 'B25:C25', 'For a job that starts now, pick "₹25,000 all year".', 1);
  note(
    ws,
    'B26:C26',
    'Professional tax is at the rates for men. Women in Maharashtra pay none up to ₹25,000 a month.',
    1,
  );
  note(
    ws,
    'B27:C27',
    `Estimates for a full year's pay in ${SITE.shortYearLabel}, for a resident under 60. Not tax advice.`,
    1,
  );
  for (const row of [23, 24, 25, 26, 27]) ws.getRow(row).height = 19;
  ws.getRow(25).height = 24;
  ws.getRow(26).height = 26;
  put(
    ws,
    'B28',
    { text: `Online version with PDF: ${SITE.domain}`, hyperlink: SITE.url },
    {},
  ).font = {
    name: FONT,
    size: 9,
    underline: true,
    color: { argb: LINK },
  };
}

/* Salary list ------------------------------------------------------------------------------- */

const LIST_COLUMNS = [
  { header: 'Name', width: 24 },
  { header: 'CTC per year (₹)', width: 17 },
  { header: 'Basic', width: 13 },
  { header: 'HRA', width: 13 },
  { header: 'Special allowance', width: 13 },
  { header: 'Gross salary', width: 13 },
  { header: 'PF', width: 11 },
  { header: 'ESI', width: 11 },
  { header: 'Prof. tax', width: 11 },
  { header: 'Income tax', width: 13 },
  { header: 'In-hand', width: 14 },
  { header: 'Employer PF', width: 13 },
  { header: 'Employer ESI', width: 13 },
  { header: 'Gratuity', width: 12 },
  { header: 'Variable pay', width: 13 },
] as const;
const EXAMPLES = [
  { name: 'Example 1', ctc: 3_00_000 },
  { name: 'Example 2', ctc: 6_00_000 },
  { name: 'Example 3', ctc: 12_00_000 },
  { name: 'Example 4', ctc: 25_00_000 },
];
/** The first person's row; the row above it holds the totals. */
export const LIST_FIRST_ROW = 6;

function listSheet(wb: ExcelJS.Workbook, input: CalculatorInput) {
  const ws = wb.addWorksheet('Salary list', {
    properties: { defaultRowHeight: 18 },
    views: [{ state: 'frozen', xSplit: 2, ySplit: LIST_FIRST_ROW - 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '4:4',
    },
  });
  const helpers = PASSES + 5;
  ws.columns = [
    ...LIST_COLUMNS.map(({ width }) => ({ width })),
    ...Array.from({ length: helpers }, () => ({ width: 12, hidden: true })),
  ];
  const letter = (index: number) => ws.getColumn(index).letter;

  heading(ws, 'A1', `Salary breakup for a list of people, ${SITE.shortYearLabel}`);
  ws.getRow(1).height = 26;
  put(
    ws,
    'A2',
    `Type or paste names and CTCs over the examples, up to ${LIST_ROWS} people. Percentages, PF, gratuity, the state and any professional tax you typed come from the Calculator sheet. New tax regime. To add a row, copy a whole row: some columns are hidden.`,
    { color: NOTE, size: 9 },
  ).alignment = { vertical: 'middle' };
  ws.mergeCells('C3:O3');
  put(ws, 'C3', 'Per month (₹)', { bold: true, align: 'center', border: box(thin) });
  LIST_COLUMNS.forEach(({ header }, i) =>
    put(ws, `${letter(i + 1)}4`, header, {
      ...cellBox,
      bold: true,
      fill: HEADER,
      align: 'center',
      wrap: true,
    }),
  );
  ws.getRow(4).height = 30;

  const last = LIST_FIRST_ROW + LIST_ROWS - 1;
  const totals = new Map<string, number>();
  for (let i = 0; i < LIST_ROWS; i++) {
    const r = LIST_FIRST_ROW + i;
    const example = EXAMPLES[i];
    put(ws, `A${r}`, example?.name ?? null, { ...cellBox, fill: INPUT });
    put(ws, `B${r}`, example?.ctc ?? null, { ...cellBox, fill: INPUT, align: 'right' }).numFmt =
      ws.getCell(`B${LIST_FIRST_ROW}`).numFmt;

    const person = example && { ...input, ctc: example.ctc };
    const result = person && calculate(person);
    const a = result?.structure.annual;
    const passes = person && wagePasses(person, PF_OPTIONS[0]);
    const own = result?.regimes.new;
    const cell = (column: string, formula: string, value: number | undefined, bold = false) => {
      // Text in the CTC column would break the row and drop out of the total without a word.
      const otherwise = column === 'C' ? `IF($B${r}="","","Check CTC")` : '""';
      put(ws, `${column}${r}`, f(`IF(ISNUMBER($B${r}),${formula},${otherwise})`, value ?? ''), {
        ...cellBox,
        bold,
        align: 'right',
        fill: bold ? IN_HAND : undefined,
      });
      if (value !== undefined) totals.set(column, (totals.get(column) ?? 0) + value);
    };

    // Hidden columns: the wage passes, then the tax steps.
    const [fixed, ...rest] = Array.from({ length: helpers }, (_, h) =>
      letter(LIST_COLUMNS.length + 1 + h),
    );
    const estimates = rest.slice(0, PASSES + 1);
    const [pfWages, income, afterRebate] = rest.slice(PASSES + 1);
    const wages = `${estimates.at(-1)}${r}`;
    const at = (column: string) => `${column}${r}`;

    cell('C', `$B${r}*BasicShare/12`, a && a.basic / 12);
    cell('D', `C${r}*HraShare`, a && a.hra / 12);
    cell(
      'E',
      `${at(fixed)}-C${r}-D${r}-PfInside*L${r}-M${r}-GratuityInside*N${r}`,
      a && a.special / 12,
    );
    cell('F', `C${r}+D${r}+E${r}`, a && a.grossFixed / 12);
    cell('G', `PfRate*${at(pfWages)}`, result?.structure.pf.employee);
    cell(
      'H',
      `IF(${wages}<=EsiCeiling,${wages}*EsiEmployeeRate,0)`,
      result?.structure.esi.employee,
    );
    cell(
      'I',
      `${professionalTax(`F${r}+INDEX(StateCountsVariable,MATCH(State,States,0))*O${r}`)}/12`,
      result && result.professionalTax.annual / 12,
    );
    cell(
      'J',
      `${withSurchargeAndCess('New', at(afterRebate), at(income))}/12`,
      own && own.tax.totalTax / 12,
    );
    cell('K', `F${r}-G${r}-H${r}-I${r}-J${r}`, own?.monthlyTakeHome, true);
    cell('L', `PfRate*${at(pfWages)}`, result?.structure.pf.employerTotal);
    cell('M', employerEsi(wages), result?.structure.esi.employer);
    cell('N', `${wages}*GratuityRate`, a && a.gratuity / 12);
    cell('O', `$B${r}*VariableShare/12`, a && a.variable / 12);

    cell(fixed, `$B${r}*(1-VariableShare)/12`, a && (a.ctcComponents - a.variable) / 12);
    estimates.forEach((column, pass) =>
      cell(
        column,
        pass === 0
          ? `MAX(C${r},${at(fixed)}/2)`
          : nextWages(`C${r}`, at(fixed), at(estimates[pass - 1])),
        passes?.[pass],
      ),
    );
    cell(pfWages, pfBase(wages), result?.structure.pf.contributionWage);
    cell(
      income,
      `MAX(0,12*(F${r}+O${r})+MAX(0,12*L${r}-EmployerPfLimit)-NewStandard)`,
      own?.taxableIncome,
    );
    cell(
      afterRebate,
      newAfterRebate(slabTax('New', at(income)), at(income)),
      own?.tax.taxAfterRebate,
    );
  }

  put(
    ws,
    'A3',
    f(
      `IF(SUMPRODUCT((B${last + 1}:B${last + 900}<>"")*1)>0,"Only the first ${LIST_ROWS} people are worked out.",IF(MIN(E${LIST_FIRST_ROW}:E${last})<-1,"Special allowance is below zero for someone.",""))`,
      '',
    ),
    { size: 9, color: WARNING },
  );
  put(ws, 'A5', 'Total', { ...cellBox, bold: true });
  const everyone = (column: string) => `SUM(${column}${LIST_FIRST_ROW}:${column}${last})`;
  put(
    ws,
    'B5',
    f(
      everyone('B'),
      EXAMPLES.reduce((s, e) => s + e.ctc, 0),
    ),
    {
      ...cellBox,
      bold: true,
      align: 'right',
    },
  );
  for (let i = 3; i <= LIST_COLUMNS.length; i++) {
    const column = letter(i);
    put(ws, `${column}5`, f(everyone(column), totals.get(column) ?? 0), {
      ...cellBox,
      bold: true,
      align: 'right',
    });
  }
}

/* Entry point ------------------------------------------------------------------------------- */

export function buildCalculatorWorkbook(): ExcelJS.Workbook {
  const input = DEFAULT_INPUT;
  const states = ptStates();
  const state = states.find(({ code }) => code === input.stateCode)!;
  const wb = new ExcelJS.Workbook();
  wb.creator = SITE.name;
  wb.lastModifiedBy = SITE.name;
  wb.title = `CTC calculator, ${SITE.shortYearLabel}`;
  wb.subject = `CTC to in-hand salary, ${SITE.taxYearLabel}`;
  // A fixed date, so the same rates always build the same file.
  wb.created = wb.modified = new Date(SITE.ratesVerifiedOn);
  wb.calcProperties.fullCalcOnLoad = true;
  calculatorSheet(wb, input, state);
  listSheet(wb, input);
  workingsSheet(wb, input, state);
  ratesSheet(wb, states);
  return wb;
}
