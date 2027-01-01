/**
 * The downloadable income tax calculator: a year's tax on salary under both regimes, and what is
 * left to deduct by March. Like the other workbooks it has no macros and only functions that Excel,
 * Google Sheets and LibreOffice share.
 *
 *   Income tax     what you fill in on the left, both regimes side by side on the right
 *   Slab by slab   how much income falls in each slab, and the tax on it
 *   Rates          slabs, surcharge and limits, from src/lib/tax
 */

import ExcelJS from 'exceljs';
import { SITE } from '../../config/site';
import { DEDUCTION_CAPS, employerNpsDeductionRate } from '../tax/deductions';
import { HRA_FIFTY_PERCENT_CITIES } from '../tax/hra';
import {
  CESS_RATE,
  NEW_REGIME_SLABS,
  OLD_REGIME_SLABS,
  REBATE,
  STANDARD_DEDUCTION,
  TAX_YEAR,
} from '../tax/rates';
import { box, captions, FONT, LINK, NOTE, put, RESULT, thin, title } from './sheet-style';
import { AMOUNT, options, pick, storeResults, upTo, validate } from './sheet-tools';
import {
  newAfterRebate,
  oldAfterRebate,
  slabTable,
  surchargeTable,
  withSurcharge,
  type Prefix,
} from './tax-tables';

export const INCOME_TAX_FILE = `income-tax-calculator-${TAX_YEAR}.xlsx`;

export const AGE_GROUPS = ['Under 60', '60 to 79', '80 or more'] as const;
/** Only the Central and State Governments count as government for the employer's NPS limit. */
export const EMPLOYERS = ['Private, PSU or bank', 'Government'] as const;
const YES_NO = ['Yes', 'No'] as const;

const INPUT = RESULT;
const ANSWER = 'FFD9EAD3';
const WARNING = 'FFCC0000';
const cellBox = { border: box(thin) };
const middle = { vertical: 'middle' } as const;

/** Results are worked out once the whole workbook exists: see `storeResults`. */
const f = (formula: string): ExcelJS.CellFormulaValue => ({ formula });
/** Nothing is worked out while something typed in cannot be read; the sheet then says why. */
const ready = (formula: string) => f(`IF(InputsReady=1,${formula},"")`);

/* What you fill in -------------------------------------------------------------------------- */

interface Field {
  row: number;
  label: string;
  name: string;
  value: string | number;
  /** A dropdown's choices. Without them the cell takes a rupee amount. */
  choices?: readonly string[];
  max?: number;
}

/** The example: a salary of 1.2 lakh a month with rent and PF, nine months into the year. */
export const INCOME_TAX_FIELDS: readonly Field[] = [
  {
    row: 5,
    label: `Your age on 31 March 20${TAX_YEAR.slice(-2)}`,
    name: 'AgeGroup',
    value: 'Under 60',
    choices: AGE_GROUPS,
  },
  { row: 6, label: 'Your employer', name: 'Employer', value: EMPLOYERS[0], choices: EMPLOYERS },
  { row: 7, label: 'Gross salary, or pension (₹)', name: 'GrossSalary', value: 14_40_000 },
  { row: 8, label: 'Basic + DA in it (₹)', name: 'BasicYear', value: 7_20_000 },
  { row: 9, label: 'HRA in it (₹)', name: 'HraYear', value: 2_88_000 },
  { row: 10, label: "Employer's NPS in it, 80CCD(2) (₹)", name: 'EmployerNps', value: 0 },
  { row: 11, label: 'Interest and other income (₹)', name: 'OtherIncome', value: 10_000 },

  { row: 14, label: 'Rent you pay (₹)', name: 'RentPaid', value: 3_00_000 },
  {
    row: 15,
    label: 'You live in one of the 8 HRA cities*',
    name: 'HraCity',
    value: 'Yes',
    choices: YES_NO,
  },
  { row: 16, label: 'Professional tax (₹)', name: 'ProfTax', value: 2_400 },
  { row: 17, label: 'Your own PF, GPF or NPS, for 80C (₹)', name: 'OwnPf', value: 86_400 },
  { row: 18, label: 'Other 80C: insurance, ELSS, fees (₹)', name: 'Investments', value: 40_000 },
  { row: 19, label: 'Your own extra NPS, 80CCD(1B) (₹)', name: 'OwnNps', value: 0 },
  { row: 20, label: 'Health insurance: you and family (₹)', name: 'HealthSelf', value: 18_000 },
  { row: 21, label: 'Health insurance: your parents (₹)', name: 'HealthParents', value: 0 },
  {
    row: 22,
    label: 'A parent is 60 or older',
    name: 'ParentsSenior',
    value: 'No',
    choices: YES_NO,
  },
  { row: 23, label: 'Home loan interest, own home (₹)', name: 'HomeLoanInterest', value: 0 },
  { row: 24, label: 'Other deductions you can claim (₹)', name: 'OtherDeductions', value: 0 },

  { row: 27, label: 'Tax deducted so far this year (₹)', name: 'TaxPaid', value: 67_275 },
  { row: 28, label: 'Salaries left, up to March', name: 'MonthsLeft', value: 3, max: 12 },
];

/** 1 when every amount is empty, zero or more, and every choice is on its list. */
const inputsReady = INCOME_TAX_FIELDS.map(({ name, choices }) =>
  choices
    ? choices.reduceRight((rest, choice) => `IF(${name}="${choice}",1,${rest})`, '0')
    : `IF(${name}="",1,IF(ISNUMBER(${name}),IF(${name}<0,0,1),0))`,
).join('*');

/* Both regimes, line by line ---------------------------------------------------------------- */

/** Shown where a regime has no such deduction. */
const NONE = '–';
/** The first line's row on the sheet. */
export const FIRST_LINE = 6;

interface Line {
  label: string;
  new: string;
  old: string;
  /** Defined names for the two cells. */
  id?: string;
  strong?: boolean;
}

const regimes = (formula: (regime: Prefix) => string) => ({
  new: formula('New'),
  old: formula('Old'),
});
const npsAllowed = (regime: Prefix) => `MIN(EmployerNps+0,${regime}NpsShare*BasicYear)`;

/**
 * "+0" turns a cleared cell into a number. Without it MIN skips the cell and returns the limit, so
 * emptying an amount would give the whole deduction instead of none.
 */
export const LINES: readonly Line[] = [
  { label: 'Gross salary', new: 'GrossSalary+0', old: 'GrossSalary+0' },
  {
    label: 'Less: standard deduction',
    ...regimes((r) => `MIN(${r}Standard,GrossSalary+0)`),
    id: 'LessStandard',
  },
  {
    label: 'Less: HRA exempt from tax',
    new: NONE,
    old: 'IF(RentPaid>0,MAX(0,MIN(HraYear+0,RentPaid-10%*BasicYear,IF(HraCity="Yes",50%,40%)*BasicYear)),0)',
    id: 'LessHra',
  },
  { label: 'Less: professional tax', new: NONE, old: 'ProfTax+0', id: 'LessProfTax' },
  { label: 'Add: interest and other income', new: 'OtherIncome+0', old: 'OtherIncome+0' },
  {
    label: 'Less: home loan interest',
    new: NONE,
    old: 'MIN(HomeLoanInterest+0,HomeLoanLimit)',
    id: 'LessHomeLoan',
  },
  {
    label: 'Less: 80C (now section 123)',
    new: NONE,
    old: 'MIN(OwnPf+Investments,InvestmentLimit)',
    id: 'LessInvestments',
  },
  { label: 'Less: extra NPS, 80CCD(1B)', new: NONE, old: 'MIN(OwnNps+0,NpsLimit)', id: 'LessNps' },
  { label: "Less: employer's NPS, 80CCD(2)", ...regimes(npsAllowed), id: 'LessEmployerNps' },
  {
    label: 'Less: health insurance, 80D',
    new: NONE,
    old: 'MIN(HealthSelf+0,IF(AgeGroup="Under 60",HealthLimit,HealthLimitSenior))+MIN(HealthParents+0,IF(ParentsSenior="Yes",HealthLimitSenior,HealthLimit))',
    id: 'LessHealth',
  },
  { label: 'Less: other deductions', new: NONE, old: 'OtherDeductions+0', id: 'LessOther' },
  {
    label: 'Taxable income',
    new: 'MAX(0,GrossSalary-NewLessStandard+OtherIncome-NewLessEmployerNps)',
    old: 'MAX(0,GrossSalary-OldLessStandard-OldLessHra-OldLessProfTax+OtherIncome-OldLessHomeLoan-OldLessInvestments-OldLessNps-OldLessEmployerNps-OldLessHealth-OldLessOther)',
    id: 'Income',
    strong: true,
  },
  { label: 'Tax by slabs', ...regimes((r) => `${r}SlabTax+0`) },
  {
    label: 'Less: rebate (87A, now section 156)',
    new: `NewSlabTax-${newAfterRebate('NewSlabTax', 'NewIncome')}`,
    old: `OldSlabTax-${oldAfterRebate('OldSlabTax', 'OldIncome')}`,
    id: 'LessRebate',
  },
  {
    label: 'Add: surcharge, above ₹50 lakh',
    ...regimes((r) => {
      const tax = `(${r}SlabTax-${r}LessRebate)`;
      return `${withSurcharge(r, tax, `${r}Income`)}-${tax}`;
    }),
    id: 'AddSurcharge',
  },
  {
    label: 'Add: 4% health and education cess',
    ...regimes((r) => `(${r}SlabTax-${r}LessRebate+${r}AddSurcharge)*CessRate`),
    id: 'AddCess',
  },
  {
    label: 'Income tax for the year',
    ...regimes((r) => `${r}SlabTax-${r}LessRebate+${r}AddSurcharge+${r}AddCess`),
    id: 'Tax',
    strong: true,
  },
];

/** The rows of a few lines the page and the tests read. */
export const lineRow = (label: string) => {
  const i = LINES.findIndex((line) => line.label === label);
  if (i < 0) throw new Error(`no line "${label}"`);
  return FIRST_LINE + i;
};
export const TAX_ROW = lineRow('Income tax for the year');
export const SAVING_ROW = TAX_ROW + 1;
export const LEFT_ROW = 27;
const CHECK_ROW = 30;

/* Income tax sheet -------------------------------------------------------------------------- */

const note = (ws: ExcelJS.Worksheet, ref: string, text: string) => {
  put(ws, ref, text, { size: 9, color: NOTE }).alignment = middle;
};

function mainSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Income tax', {
    properties: { defaultRowHeight: 18 },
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
  ws.columns = [3, 42, 21, 4, 42, 18, 18].map((width) => ({ width }));

  put(ws, 'B1', `Income tax calculator, ${SITE.shortYearLabel}`, {
    bold: true,
    size: 15,
  }).alignment = middle;
  ws.getRow(1).height = 28;
  put(ws, 'B2', 'Fill in the yellow cells with amounts for the whole year, April to March.', {
    color: NOTE,
  }).alignment = middle;

  const left = ['B', 'C'];
  title(ws, 4, 'Your income this year', left);
  title(ws, 13, 'Only for the old tax regime', left);
  title(ws, 26, 'Tax already taken from your salary', left);
  for (const { row, label, name, value } of INCOME_TAX_FIELDS) {
    put(ws, `B${row}`, label, cellBox);
    put(ws, `C${row}`, value, { ...cellBox, fill: INPUT, align: 'right' });
    wb.definedNames.add(`'Income tax'!$C$${row}`, name);
  }
  // One rule for each run of amounts, and one for every other cell.
  for (let i = 0; i < INCOME_TAX_FIELDS.length; i++) {
    const { row, choices, max } = INCOME_TAX_FIELDS[i];
    if (choices) validate(ws, `C${row}`, pick(options(choices)));
    else if (max) validate(ws, `C${row}`, upTo(max, `Type a number from 0 to ${max}.`));
    else {
      let last = row;
      for (let next = INCOME_TAX_FIELDS[i + 1]; ; next = INCOME_TAX_FIELDS[i + 1]) {
        if (next?.row !== last + 1 || next.choices || next.max) break;
        last = next.row;
        i += 1;
      }
      validate(ws, last > row ? `C${row}:C${last}` : `C${row}`, AMOUNT);
    }
  }

  const right = ['E', 'F', 'G'];
  title(ws, 4, 'Tax in both regimes', right);
  captions(ws, 5, ['For the year', 'New regime (₹)', 'Old regime (₹)'], right);
  const pair = (
    row: number,
    label: ExcelJS.CellValue,
    values: readonly (string | ExcelJS.CellFormulaValue)[],
    { strong = false, fill }: { strong?: boolean; fill?: string } = {},
  ) => {
    put(ws, `E${row}`, label, { ...cellBox, bold: strong, fill }).numFmt = 'General';
    values.forEach((value, i) =>
      put(ws, `${right[i + 1]}${row}`, value, { ...cellBox, bold: strong, fill, align: 'right' }),
    );
  };
  LINES.forEach((line, i) => {
    const row = FIRST_LINE + i;
    const [fresh, old] = [line.new, line.old].map((x) => (x === NONE ? NONE : ready(x)));
    pair(row, line.label, [fresh, old], {
      strong: line.strong,
      fill: row === TAX_ROW ? ANSWER : undefined,
    });
    if (!line.id) return;
    if (line.new !== NONE) wb.definedNames.add(`'Income tax'!$F$${row}`, `New${line.id}`);
    wb.definedNames.add(`'Income tax'!$G$${row}`, `Old${line.id}`);
  });

  // The saving sits under the regime that gives it.
  pair(SAVING_ROW, 'Lower by', [
    f('IF(InputsReady=1,IF(NewTax<OldTax,OldTax-NewTax,""),"")'),
    f('IF(InputsReady=1,IF(OldTax<NewTax,NewTax-OldTax,""),"")'),
  ]);

  title(ws, LEFT_ROW - 2, 'Tax left until March', right);
  captions(ws, LEFT_ROW - 1, ['If you stay in', 'New regime (₹)', 'Old regime (₹)'], right);
  const both = (formula: (regime: Prefix) => string) =>
    (['New', 'Old'] as const).map((regime) => ready(formula(regime)));
  pair(
    LEFT_ROW,
    'Still to be deducted',
    both((r) => `MAX(0,${r}Tax-TaxPaid)`),
  );
  pair(
    LEFT_ROW + 1,
    'From each salary left',
    both((r) => `IF(MonthsLeft>0,MAX(0,${r}Tax-TaxPaid)/MonthsLeft,"")`),
    { strong: true, fill: ANSWER },
  );
  pair(
    LEFT_ROW + 2,
    'Deducted too much: claim it in your return',
    both((r) => `MAX(0,TaxPaid-${r}Tax)`),
  );

  ws.mergeCells(`E${CHECK_ROW}:G${CHECK_ROW + 1}`);
  put(
    ws,
    `E${CHECK_ROW}`,
    f(
      'IF(InputsReady=0,"A yellow cell has text or a negative amount where a number belongs, or a choice that is not on its list.",IF(BasicYear+HraYear+EmployerNps>GrossSalary,"Basic, HRA and the employer\'s NPS come to more than the gross salary. Check those amounts.",IF(BasicYear+0=0,IF(HraYear+EmployerNps>0,"Type your Basic + DA: HRA and the employer\'s NPS are deducted only up to a share of it.",""),"")))',
    ),
    { size: 9, color: WARNING, wrap: true },
  );

  [
    `*${HRA_FIFTY_PERCENT_CITIES.slice(0, -1).join(', ')} and ${HRA_FIFTY_PERCENT_CITIES.at(-1)}.`,
    "Leave the employer's PF out of the gross salary, but count the employer's NPS in it.",
    'Your own pension counts as salary. An annuity you bought goes under other income.',
    'For residents. Not for capital gains, business income, a let-out house or family pension.',
    'An estimate to plan with, not tax advice.',
  ].forEach((text, i) => note(ws, `B${30 + i}`, text));
  put(ws, 'B35', { text: `Rates and calculators: ${SITE.domain}`, hyperlink: SITE.url }, {}).font =
    { name: FONT, size: 9, underline: true, color: { argb: LINK } };
}

/* Slab by slab ------------------------------------------------------------------------------ */

function slabSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Slab by slab', {
    properties: { defaultRowHeight: 18 },
    views: [{ showGridLines: false }],
  });
  ws.columns = [3, 20, 20, 12, 26, 18].map((width) => ({ width }));
  const columns = ['B', 'C', 'D', 'E', 'F'];
  put(ws, 'B1', 'How the slabs add up', { bold: true, size: 14 }).alignment = middle;
  ws.getRow(1).height = 26;

  let row = 3;
  for (const [prefix, heading, count, rates] of [
    ['New', 'New regime', NEW_REGIME_SLABS.length, 5],
    ['Old', 'Old regime, for your age', OLD_REGIME_SLABS.below60.length, 15],
  ] as const) {
    title(ws, row, heading, columns);
    captions(
      ws,
      row + 1,
      ['Income above (₹)', 'Up to (₹)', 'Rate', 'Your income in this slab', 'Tax on it (₹)'],
      columns,
    );
    const first = row + 2;
    const last = first + count - 1;
    for (let at = first; at <= last; at++) {
      const source = rates + at - first;
      const style = { ...cellBox, align: 'right' } as const;
      const top = at === last;
      put(ws, `B${at}`, f(`Rates!B${source}`), style);
      put(ws, `C${at}`, top ? 'No limit' : f(`B${at + 1}`), style);
      put(ws, `D${at}`, f(`Rates!C${source}`), style).numFmt = '0%';
      const income = `${prefix}Income`;
      put(
        ws,
        `E${at}`,
        ready(top ? `MAX(0,${income}-B${at})` : `MAX(0,MIN(${income},C${at})-B${at})`),
        style,
      );
      put(ws, `F${at}`, ready(`E${at}*D${at}`), style);
    }
    const sum = last + 1;
    for (const c of columns) put(ws, `${c}${sum}`, null, cellBox);
    put(ws, `B${sum}`, 'Total', { ...cellBox, bold: true });
    for (const c of ['E', 'F'])
      put(ws, `${c}${sum}`, ready(`SUM(${c}${first}:${c}${last})`), {
        ...cellBox,
        bold: true,
        align: 'right',
      });
    wb.definedNames.add(`'Slab by slab'!$F$${sum}`, `${prefix}SlabTax`);
    row = sum + 2;
  }
  note(ws, `B${row}`, 'This is before the rebate, surcharge and cess on the Income tax sheet.');
  note(ws, `B${row + 1}`, 'From 80, old-regime tax starts at ₹5 lakh, so its 5% slab is empty.');
}

/* Rates ------------------------------------------------------------------------------------- */

function ratesSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Rates', { properties: { defaultRowHeight: 17 } });
  ws.columns = [3, 46, 16, 24, 16, 24].map((width) => ({ width }));
  put(ws, 'B1', `Rates for ${SITE.taxYearLabel}`, { bold: true, size: 14 }).alignment = middle;
  ws.getRow(1).height = 26;

  let row = slabTable(ws, 3, 'New regime', NEW_REGIME_SLABS, 'New');
  row = slabTable(
    ws,
    row,
    'Old regime, for the age group you picked',
    OLD_REGIME_SLABS.below60,
    'Old',
    (i) =>
      i === 1
        ? f(
            'IF(AgeGroup="80 or more",FreeFromEighty,IF(AgeGroup="60 to 79",FreeFromSixty,FreeUnderSixty))',
          )
        : undefined,
  );
  row = surchargeTable(ws, row);

  const single = (text: string, value: number, id: string, format?: string) => {
    row += 1;
    put(ws, `B${row}`, text, cellBox);
    const cell = put(ws, `C${row}`, value, { ...cellBox, align: 'right' });
    if (format) cell.numFmt = format;
    wb.definedNames.add(`Rates!$C$${row}`, id);
  };
  title(ws, row, 'Limits and rates', ['B', 'C']);
  single('Old regime: no tax up to, under 60', OLD_REGIME_SLABS.below60[0].upTo, 'FreeUnderSixty');
  single('Old regime: no tax up to, 60 to 79', OLD_REGIME_SLABS.senior[0].upTo, 'FreeFromSixty');
  single(
    'Old regime: no tax up to, 80 or more',
    OLD_REGIME_SLABS.superSenior[0].upTo,
    'FreeFromEighty',
  );
  single('Standard deduction, new regime', STANDARD_DEDUCTION.new, 'NewStandard');
  single('Standard deduction, old regime', STANDARD_DEDUCTION.old, 'OldStandard');
  single('Rebate up to this income, new regime', REBATE.new.incomeLimit, 'NewRebateLimit');
  single('Largest rebate, new regime', REBATE.new.maxRebate, 'NewRebate');
  single('Rebate up to this income, old regime', REBATE.old.incomeLimit, 'OldRebateLimit');
  single('Largest rebate, old regime', REBATE.old.maxRebate, 'OldRebate');
  single('Health and education cess', CESS_RATE, 'CessRate', '0%');
  single('80C limit (now section 123)', DEDUCTION_CAPS.sec80C, 'InvestmentLimit');
  single('80CCD(1B) limit, own extra NPS', DEDUCTION_CAPS.nps80CCD1B, 'NpsLimit');
  single('80D limit, under 60', DEDUCTION_CAPS.healthInsuranceSelf, 'HealthLimit');
  single('80D limit, 60 or older', DEDUCTION_CAPS.healthInsuranceSelfSenior, 'HealthLimitSenior');
  single('Home loan interest limit', DEDUCTION_CAPS.selfOccupiedInterest, 'HomeLoanLimit');

  const share = (regime: 'new' | 'old', id: string) => {
    row += 1;
    put(ws, `B${row}`, `Employer's NPS, share of Basic + DA, ${regime} regime`, cellBox);
    const [government, other] = (['government', 'other'] as const).map((employer) =>
      Math.round(employerNpsDeductionRate(regime, employer) * 100),
    );
    put(
      ws,
      `C${row}`,
      government === other
        ? government / 100
        : f(`IF(Employer="Government",${government}%,${other}%)`),
      { ...cellBox, align: 'right' },
    ).numFmt = '0%';
    wb.definedNames.add(`Rates!$C$${row}`, id);
  };
  share('new', 'NewNpsShare');
  share('old', 'OldNpsShare');

  row += 2;
  put(ws, `B${row}`, 'Everything typed in can be read (1 for yes)', cellBox);
  put(ws, `C${row}`, f(inputsReady), { ...cellBox, align: 'right' });
  wb.definedNames.add(`Rates!$C$${row}`, 'InputsReady');
}

/* Entry point ------------------------------------------------------------------------------- */

export function buildIncomeTaxWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = SITE.name;
  wb.lastModifiedBy = SITE.name;
  wb.title = `Income tax calculator, ${SITE.shortYearLabel}`;
  // A fixed date, so the same rates always build the same file.
  wb.created = wb.modified = new Date(SITE.ratesVerifiedOn);
  wb.calcProperties.fullCalcOnLoad = true;
  mainSheet(wb);
  slabSheet(wb);
  ratesSheet(wb);
  storeResults(wb);
  return wb;
}
