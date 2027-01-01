/**
 * The downloadable salary slip: a month's payroll for a small company in plain formulas. Like the
 * CTC calculator workbook it has no macros and only functions that Excel, Google Sheets and
 * LibreOffice share.
 *
 *   Salary slip    one printable A4 slip, filled in from the code picked at the top
 *   Salary sheet   one row per person: fixed pay, this month's changes, deductions and net pay
 *   Company        name, month, and the PF and ESI rates
 *   Lists          numbers in words, and the days in each month
 */

import ExcelJS from 'exceljs';
import { SITE } from '../../config/site';
import { ESI } from '../tax/esi';
import { EPF } from '../tax/provident-fund';
import { evaluator } from './evaluate';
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

export const SLIP_FILE = 'salary-slip-format.xlsx';
/** How many people the Salary sheet has formulas for, and the first one's row. */
export const STAFF_ROWS = 50;
export const STAFF_FIRST_ROW = 6;
const LAST_ROW = STAFF_FIRST_ROW + STAFF_ROWS - 1;

const INPUT = RESULT;
const NET = 'FFD9EAD3';
const WARNING = 'FFCC0000';
const DATE = 'dd mmm yyyy';
const TEXT = '@';
const cellBox = { border: box(thin) };

/** Results are worked out once the whole workbook exists: see `storeResults`. */
const f = (formula: string): ExcelJS.CellFormulaValue => ({ formula });

export const PF_CHOICES = ['Ceiling', 'Full', 'No'] as const;
export const ESI_CHOICES = ['Auto', 'Yes', 'No'] as const;
export const DAY_CHOICES = ['Days in the month', '30 days', '26 days'] as const;

/* Helpers ----------------------------------------------------------------------------------- */

const middle = { vertical: 'middle' } as const;

const pick = (source: string, error = 'Choose one from the list.'): ExcelJS.DataValidation => ({
  type: 'list',
  allowBlank: true,
  formulae: [source],
  showErrorMessage: true,
  errorTitle: 'Pick from the list',
  error,
});
const options = (items: readonly string[]) => `"${items.join(',')}"`;

const upTo = (max: number, error: string): ExcelJS.DataValidation => ({
  type: 'decimal',
  operator: 'between',
  allowBlank: true,
  formulae: [0, max],
  showErrorMessage: true,
  errorTitle: 'Check this number',
  error,
});
const AMOUNT = upTo(100_00_00_000, 'Type a rupee amount, without commas or words.');

/** One rule for a whole column. Set cell by cell, ExcelJS would write overlapping ranges. */
function validate(ws: ExcelJS.Worksheet, range: string, rule: ExcelJS.DataValidation) {
  // Missing from ExcelJS's types.
  const { dataValidations } = ws as unknown as {
    dataValidations: { add: (range: string, rule: ExcelJS.DataValidation) => void };
  };
  dataValidations.add(range, rule);
}

const note = (ws: ExcelJS.Worksheet, ref: string, text: string) => {
  put(ws, ref, text, { size: 9, color: NOTE }).alignment = middle;
};

/* Salary sheet ------------------------------------------------------------------------------ */

/** The cell of a column, by name, on the row being written. */
type At = (name: string) => string;

interface Column {
  /** The defined name of the column's cells, which the slip reads. */
  name: string;
  header: string;
  width: number;
  /** What the employer types. Columns without it are formulas. */
  input?: 'text' | 'date' | 'money' | 'days' | 'pf' | 'esi';
  formula?: (at: At) => string;
  /** Worked out even while the row has something to fix. */
  always?: boolean;
  hidden?: boolean;
  bold?: boolean;
  /** Not added up in the Total row. */
  noTotal?: boolean;
}

/** Half of all pay with the employer's PF in it, the least that counts as wages (Code on Wages, s.2(y)). */
const halfOfPay = (pay: string, pf: string) =>
  `IF(${pf}="Ceiling",MIN(${pay}/(2-PfRate),(${pay}+PfRate*PfCeiling)/2),IF(${pf}="Full",${pay}/(2-PfRate),${pay}/2))`;
const pfWages = (wages: string, pf: string) =>
  `IF(${pf}="Ceiling",MIN(${wages},PfCeiling),IF(${pf}="Full",${wages},0))`;
/** ESI goes up to the next rupee, after dropping stray fractions of a paisa. */
const esi = (at: At, rate: string) => {
  const due = `ROUNDUP(ROUND(${at('MonthWages')}*${rate},2),0)`;
  const auto = `IF(${at('FullWages')}<=EsiLimit,${due},0)`;
  return `IF(EsiApplies="Yes",IF(${at('StaffEsi')}="No",0,IF(${at('StaffEsi')}="Yes",${due},${auto})),0)`;
};
const earned = (rate: string) => (at: At) => `ROUND(${at(rate)}*${at('DaysCounted')}/PayDays,0)`;
/** Typed amounts count in whole rupees, so the lines on the slip always add up. */
const whole = (ref: string) => `ROUND(${ref},0)`;

const oneOf = (ref: string, items: readonly string[], otherwise = '0') =>
  items.reduceRight((rest, item) => `IF(${ref}="${item}",1,${rest})`, otherwise);
const PF_VALID = (at: At) => oneOf(at('StaffPf'), PF_CHOICES);
const ESI_VALID = (at: At) => oneOf(at('StaffEsi'), ['', ...ESI_CHOICES]);
/** Amounts that may be left empty. Text pasted into one would otherwise count in some sums only. */
const OPTIONAL = [
  'RateHra',
  'RateOther',
  'StaffDays',
  'StaffOvertime',
  'StaffIncentive',
  'StaffProfTax',
  'StaffIncomeTax',
  'StaffLoan',
];

export const STAFF_COLUMNS: readonly Column[] = [
  { name: 'StaffCode', header: 'Employee code', width: 11, input: 'text' },
  { name: 'StaffName', header: 'Name', width: 22, input: 'text' },
  { name: 'StaffDesignation', header: 'Designation', width: 20, input: 'text' },
  { name: 'StaffDepartment', header: 'Department', width: 16, input: 'text' },
  { name: 'StaffRelative', header: 'Parent or spouse', width: 20, input: 'text' },
  { name: 'StaffJoined', header: 'Date of joining', width: 14, input: 'date' },
  { name: 'StaffUan', header: 'UAN (PF)', width: 16, input: 'text' },
  { name: 'StaffEsiNumber', header: 'ESI number', width: 14, input: 'text' },
  { name: 'StaffBank', header: 'Bank a/c, last 4 digits', width: 13, input: 'text' },
  { name: 'RateBasic', header: 'Basic + DA', width: 12, input: 'money' },
  { name: 'RateHra', header: 'HRA', width: 12, input: 'money' },
  { name: 'RateOther', header: 'Other allowances', width: 12, input: 'money' },
  { name: 'StaffDays', header: 'Days paid', width: 9, input: 'days', noTotal: true },
  { name: 'StaffOvertime', header: 'Overtime', width: 11, input: 'money' },
  { name: 'StaffIncentive', header: 'Incentive', width: 11, input: 'money' },
  { name: 'StaffPf', header: 'PF on', width: 10, input: 'pf' },
  { name: 'StaffEsi', header: 'ESI', width: 8, input: 'esi' },
  { name: 'StaffProfTax', header: 'Professional tax', width: 12, input: 'money' },
  { name: 'StaffIncomeTax', header: 'Income tax (TDS)', width: 11, input: 'money' },
  { name: 'StaffLoan', header: 'Loan, other', width: 11, input: 'money' },
  { name: 'PaidBasic', header: 'Basic + DA', width: 12, formula: earned('RateBasic') },
  { name: 'PaidHra', header: 'HRA', width: 12, formula: earned('RateHra') },
  { name: 'PaidOther', header: 'Other allowances', width: 12, formula: earned('RateOther') },
  {
    name: 'PaidGross',
    header: 'Gross earnings',
    width: 13,
    formula: (at) =>
      `${at('PaidBasic')}+${at('PaidHra')}+${at('PaidOther')}+${whole(at('StaffOvertime'))}+${whole(at('StaffIncentive'))}`,
  },
  {
    name: 'PaidPf',
    header: 'PF',
    width: 11,
    formula: (at) => `ROUND(${pfWages(at('MonthWages'), at('StaffPf'))}*PfRate,0)`,
  },
  { name: 'PaidEsi', header: 'ESI', width: 10, formula: (at) => esi(at, 'EsiRate') },
  {
    name: 'PaidDeductions',
    header: 'Total deductions',
    width: 12,
    formula: (at) =>
      `${at('PaidPf')}+${at('PaidEsi')}+${whole(at('StaffProfTax'))}+${whole(at('StaffIncomeTax'))}+${whole(at('StaffLoan'))}`,
  },
  {
    name: 'PaidNet',
    header: 'Net pay',
    width: 13,
    bold: true,
    formula: (at) => `${at('PaidGross')}-${at('PaidDeductions')}`,
  },
  {
    name: 'EmployerPf',
    header: 'Employer PF',
    width: 11,
    // The same 12%, part of which goes to the pension scheme.
    formula: (at) => at('PaidPf'),
  },
  {
    name: 'EmployerEsi',
    header: 'Employer ESI',
    width: 11,
    formula: (at) => esi(at, 'EsiEmployerRate'),
  },
  {
    name: 'StaffCheck',
    header: 'Check',
    width: 40,
    noTotal: true,
    always: true,
    formula: (at) =>
      [
        [`${at('StaffCode')}&${at('StaffName')}&${at('RateBasic')}=""`, ''],
        [`${at('CodeText')}=""`, 'Add an employee code'],
        [`SUMPRODUCT((CodeText=${at('CodeText')})*1)>1`, 'Two people have this code'],
        [`${at('RateBasic')}=""`, 'Type the basic pay'],
        [`${PF_VALID(at)}=0`, 'Pick Ceiling, Full or No for PF'],
        [`${ESI_VALID(at)}=0`, 'Pick Auto, Yes or No for ESI'],
        [`${at('RowReady')}=0`, 'An amount or the days are text, not a number'],
        [`${at('StaffDays')}>PayDays`, 'More days than the month has'],
        [`${at('PaidNet')}<0`, 'Net pay is below zero'],
        [`${at('PaidDeductions')}>${at('PaidGross')}/2`, 'Deductions are over half of the pay'],
      ].reduceRight((rest, [test, text]) => `IF(${test},"${text}",${rest})`, '""'),
  },
  {
    name: 'CodeText',
    header: 'Code as text',
    width: 12,
    hidden: true,
    noTotal: true,
    always: true,
    // 101 and "101" are the same code to a person but not to a spreadsheet.
    formula: (at) => `${at('StaffCode')}&""`,
  },
  {
    name: 'RowReady',
    header: 'Row can be worked out',
    width: 12,
    hidden: true,
    noTotal: true,
    always: true,
    formula: (at) =>
      [
        `IF(ISNUMBER(${at('RateBasic')}),1,0)`,
        PF_VALID(at),
        ESI_VALID(at),
        ...OPTIONAL.map((name) => `IF(${at(name)}="",1,IF(ISNUMBER(${at(name)}),1,0))`),
      ].join('*'),
  },
  {
    name: 'DaysCounted',
    header: 'Days counted',
    width: 12,
    hidden: true,
    noTotal: true,
    formula: (at) => `IF(${at('StaffDays')}="",PayDays,MIN(${at('StaffDays')},PayDays))`,
  },
  {
    name: 'FullWages',
    header: 'Wages, full month',
    width: 12,
    hidden: true,
    noTotal: true,
    formula: (at) =>
      `MAX(${at('RateBasic')},${halfOfPay(`(${at('RateBasic')}+${at('RateHra')}+${at('RateOther')})`, at('StaffPf'))})`,
  },
  {
    name: 'MonthWages',
    header: 'Wages, this month',
    width: 12,
    hidden: true,
    noTotal: true,
    // Overtime is part of the pay the 50% rule looks at; incentives are not.
    formula: (at) =>
      `MAX(${at('PaidBasic')},${halfOfPay(`(${at('PaidBasic')}+${at('PaidHra')}+${at('PaidOther')}+${whole(at('StaffOvertime'))})`, at('StaffPf'))})`,
  },
];

type Entry = string | number | Date | null;
/** Made-up people, to show what goes where. */
export const EXAMPLE_STAFF: readonly Record<string, Entry>[] = [
  {
    StaffCode: 'E001',
    StaffName: 'Asha Patil',
    StaffDesignation: 'Accounts Assistant',
    StaffDepartment: 'Accounts',
    StaffRelative: 'Suresh Patil',
    StaffJoined: new Date(Date.UTC(2024, 5, 3)),
    StaffUan: '100000000001',
    StaffEsiNumber: '3100000001',
    StaffBank: '4821',
    RateBasic: 18_000,
    RateHra: 7_200,
    RateOther: 4_800,
    StaffDays: 30,
    StaffOvertime: 0,
    StaffIncentive: 0,
    StaffPf: 'Ceiling',
    StaffEsi: 'Auto',
    StaffProfTax: 200,
    StaffIncomeTax: 0,
    StaffLoan: 0,
  },
  {
    StaffCode: 'E002',
    StaffName: 'Rahul Verma',
    StaffDesignation: 'Sales Manager',
    StaffDepartment: 'Sales',
    StaffRelative: 'Neha Verma',
    StaffJoined: new Date(Date.UTC(2022, 0, 10)),
    StaffUan: '100000000002',
    StaffEsiNumber: null,
    StaffBank: '0937',
    RateBasic: 40_000,
    RateHra: 20_000,
    RateOther: 15_000,
    StaffDays: null,
    StaffOvertime: 0,
    StaffIncentive: 6_000,
    StaffPf: 'Ceiling',
    StaffEsi: 'Auto',
    StaffProfTax: 200,
    StaffIncomeTax: 0,
    StaffLoan: 5_000,
  },
  {
    StaffCode: 'E003',
    StaffName: 'Imran Shaikh',
    StaffDesignation: 'Store Helper',
    StaffDepartment: 'Operations',
    StaffRelative: 'Yusuf Shaikh',
    StaffJoined: new Date(Date.UTC(2026, 7, 17)),
    StaffUan: '100000000003',
    StaffEsiNumber: '3100000003',
    StaffBank: '7710',
    RateBasic: 14_000,
    RateHra: 3_000,
    RateOther: 1_000,
    StaffDays: null,
    StaffOvertime: 1_250,
    StaffIncentive: 0,
    StaffPf: 'Full',
    StaffEsi: 'Auto',
    StaffProfTax: 200,
    StaffIncomeTax: 0,
    StaffLoan: 0,
  },
];

function staffSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Salary sheet', {
    properties: { defaultRowHeight: 18 },
    views: [{ state: 'frozen', xSplit: 2, ySplit: STAFF_FIRST_ROW - 1, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 2,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      printTitlesRow: '4:4',
      printTitlesColumn: 'A:B',
    },
  });
  ws.columns = STAFF_COLUMNS.map(({ width, hidden }) => ({ width, hidden }));
  const letters = new Map(STAFF_COLUMNS.map(({ name }, i) => [name, ws.getColumn(i + 1).letter]));
  const letter = (name: string) => letters.get(name)!;

  put(ws, 'A1', f('"Salary sheet for "&SalaryMonth&" "&SalaryYear'), {
    bold: true,
    size: 14,
  }).alignment = middle;
  ws.getRow(1).height = 26;
  note(
    ws,
    'A2',
    `Type over the examples in the yellow cells, one row per person, up to ${STAFF_ROWS}. Use the empty rows below them rather than inserting new ones.`,
  );
  note(
    ws,
    'A3',
    'Leave "Days paid" empty for a full month. On a 26-day basis, count working days only.',
  );

  const group = (from: string, to: string, text: string) => {
    ws.mergeCells(`${letter(from)}3:${letter(to)}3`);
    put(ws, `${letter(from)}3`, text, { ...cellBox, bold: true, align: 'center' });
  };
  group('RateBasic', 'RateOther', 'Pay for a full month (₹)');
  group('StaffDays', 'StaffLoan', 'This month');
  group('PaidBasic', 'PaidNet', 'Worked out for this month (₹)');
  group('EmployerPf', 'EmployerEsi', 'Paid on top (₹)');

  STAFF_COLUMNS.forEach((column) => {
    const at = letter(column.name);
    const range = `${at}${STAFF_FIRST_ROW}:${at}${LAST_ROW}`;
    wb.definedNames.add(`'Salary sheet'!$${at}$${STAFF_FIRST_ROW}:$${at}$${LAST_ROW}`, column.name);
    if (column.input === 'money') validate(ws, range, AMOUNT);
    if (column.input === 'days')
      validate(ws, range, upTo(31, 'Type the days to be paid, from 0 to 31, or leave it empty.'));
    if (column.input === 'pf') validate(ws, range, pick(options(PF_CHOICES)));
    if (column.input === 'esi') validate(ws, range, pick(options(ESI_CHOICES)));
    put(ws, `${at}4`, column.header, {
      ...cellBox,
      bold: true,
      fill: HEADER,
      align: 'center',
      wrap: true,
    });
    const total = !column.noTotal && (column.input === 'money' || column.formula);
    put(ws, `${at}5`, column.name === 'StaffCode' ? 'Total' : total ? f(`SUM(${range})`) : null, {
      ...cellBox,
      bold: true,
      align: total ? 'right' : 'left',
    });
  });
  ws.getRow(4).height = 30;

  for (let row = STAFF_FIRST_ROW; row <= LAST_ROW; row++) {
    const person = EXAMPLE_STAFF[row - STAFF_FIRST_ROW];
    const at = (name: string) => `${letter(name)}${row}`;
    for (const column of STAFF_COLUMNS) {
      const ref = at(column.name);
      if (column.input) {
        const text = ['text', 'pf', 'esi'].includes(column.input);
        const cell = put(ws, ref, person?.[column.name] ?? null, {
          ...cellBox,
          fill: INPUT,
          align: text || column.input === 'date' ? 'left' : 'right',
        });
        if (column.input === 'text') cell.numFmt = TEXT;
        if (column.input === 'date') cell.numFmt = DATE;
        if (column.input === 'money') cell.numFmt = INDIAN;
        if (column.input === 'days') cell.numFmt = 'General';
      } else if (column.formula) {
        const formula = column.formula(at);
        const check = column.name === 'StaffCheck';
        put(ws, ref, f(column.always ? formula : `IF(${at('RowReady')}=1,${formula},"")`), {
          ...cellBox,
          bold: column.bold,
          fill: column.bold ? NET : undefined,
          align: check ? 'left' : 'right',
          ...(check && { size: 9, color: WARNING }),
        });
      }
    }
  }
}

/* Company ----------------------------------------------------------------------------------- */

const MONTHS: readonly [string, number][] = [
  ['January', 31],
  ['February', 28],
  ['March', 31],
  ['April', 30],
  ['May', 31],
  ['June', 30],
  ['July', 31],
  ['August', 31],
  ['September', 30],
  ['October', 31],
  ['November', 30],
  ['December', 31],
];

function companySheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Company', {
    properties: { defaultRowHeight: 19 },
    views: [{ showGridLines: false }],
  });
  ws.columns = [3, 38, 46, 4, 60].map((width) => ({ width }));
  const side = ['B', 'C'];
  const field = (
    row: number,
    text: string,
    value: ExcelJS.CellValue,
    name: string,
    { format, input = true, about }: { format?: string; input?: boolean; about?: string } = {},
  ) => {
    put(ws, `B${row}`, text, cellBox);
    const cell = put(ws, `C${row}`, value, { ...cellBox, fill: input ? INPUT : undefined });
    if (format) cell.numFmt = format;
    wb.definedNames.add(`Company!$C$${row}`, name);
    if (about) note(ws, `E${row}`, about);
    return cell;
  };

  put(ws, 'B1', 'Company, month and rates', { bold: true, size: 14 }).alignment = middle;
  ws.getRow(1).height = 26;
  note(ws, 'B2', 'Change the yellow cells. The slip and the salary sheet follow.');

  title(ws, 4, 'Your company', side);
  field(5, 'Company name', 'Your Company Private Limited', 'CompanyName');
  field(6, 'Address', '12 Example Road, Pune 411001', 'CompanyAddress');

  title(ws, 8, 'This month', side);
  field(9, 'Month', 'January', 'SalaryMonth').dataValidation = pick('MonthNames');
  field(10, 'Year', 2027, 'SalaryYear', { format: '0' });
  field(11, 'Payment date', new Date(Date.UTC(2027, 0, 30)), 'PaymentDate', { format: DATE });
  field(12, "A month's pay is for", DAY_CHOICES[0], 'DayBasis', {
    about: 'Decides what one day is worth. Your pay policy or offer letters say which.',
  }).dataValidation = pick(options(DAY_CHOICES));
  field(
    13,
    'Days it is divided by',
    f(
      'IF(DayBasis="30 days",30,IF(DayBasis="26 days",26,INDEX(MonthDays,MATCH(SalaryMonth,MonthNames,0))+IF(AND(SalaryMonth="February",MOD(SalaryYear,4)=0),1,0)))',
    ),
    'PayDays',
    { format: '0', input: false },
  );

  title(ws, 15, 'PF and ESI', side);
  field(16, 'PF rate, each side', EPF.employeeRate, 'PfRate', { format: '0.00%' });
  field(17, 'PF wage ceiling a month (₹)', EPF.wageCeiling, 'PfCeiling', {
    about: '₹15,000 up to August 2026. September 2026 was split, so work out its PF separately.',
  });
  field(18, 'ESI applies to your company', 'Yes', 'EsiApplies', {
    about: 'Generally from 10 employees, or from one in hazardous work.',
  }).dataValidation = pick('"Yes,No"');
  field(19, 'ESI rate, employee', ESI.employeeRate, 'EsiRate', { format: '0.00%' });
  field(20, 'ESI rate, employer', ESI.employerRate, 'EsiEmployerRate', { format: '0.00%' });
  field(21, 'ESI wage limit a month (₹)', ESI.wageCeiling, 'EsiLimit', {
    about:
      'If a raise takes someone past it, set their ESI to Yes until the end of March or September.',
  });

  [
    'PF and ESI are on Basic + DA, or on half of all pay (with the employer PF counted in) if that is more.',
    'These are the rules since 21 November 2025, so do not use this file for earlier months.',
    'Professional tax and income tax are typed in on the Salary sheet: they depend on the state and the year.',
    'Not worked out here: the yearly statutory bonus, and the PF administration and EDLI charges.',
  ].forEach((text, i) => note(ws, `B${23 + i}`, text));
  put(ws, 'B28', { text: `Rates and calculators: ${SITE.domain}`, hyperlink: SITE.url }, {}).font =
    { name: FONT, size: 9, underline: true, color: { argb: LINK } };
}

/* Lists ------------------------------------------------------------------------------------- */

const ONES =
  'One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(
    ' ',
  );
const TENS = 'Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');

/** "Forty-Seven", for 1 to 99. */
export function numberWord(n: number): string {
  if (n < 20) return ONES[n - 1];
  const tens = TENS[Math.floor(n / 10) - 2];
  return n % 10 ? `${tens}-${ONES[(n % 10) - 1]}` : tens;
}

function listsSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Lists', { views: [{ showGridLines: false }] });
  ws.columns = [10, 18, 4, 14, 10, 4, 14, 16, 28].map((width) => ({ width }));
  const name = (range: string, id: string) => wb.definedNames.add(`Lists!${range}`, id);

  captions(ws, 1, ['Number', 'In words'], ['A', 'B']);
  for (let n = 1; n <= 99; n++) {
    put(ws, `A${n + 1}`, n, cellBox);
    put(ws, `B${n + 1}`, numberWord(n), cellBox);
  }
  name('$B$2:$B$100', 'NumberWords');

  captions(ws, 1, ['Month', 'Days'], ['D', 'E']);
  MONTHS.forEach(([month, days], i) => {
    put(ws, `D${i + 2}`, month, cellBox);
    put(ws, `E${i + 2}`, days, cellBox);
  });
  name('$D$2:$D$13', 'MonthNames');
  name('$E$2:$E$13', 'MonthDays');

  // The net pay on the slip, split the Indian way.
  captions(ws, 1, ['Net pay', 'How many', 'In words'], ['G', 'H', 'I']);
  const parts: [string, string, string][] = [
    ['Crore', 'INT(SlipNet/10000000)', ' Crore '],
    ['Lakh', 'INT(MOD(SlipNet,10000000)/100000)', ' Lakh '],
    ['Thousand', 'INT(MOD(SlipNet,100000)/1000)', ' Thousand '],
    ['Hundred', 'INT(MOD(SlipNet,1000)/100)', ' Hundred '],
    ['The rest', 'MOD(SlipNet,100)', ' '],
  ];
  parts.forEach(([label, count, after], i) => {
    const row = i + 2;
    put(ws, `G${row}`, label, cellBox);
    put(ws, `H${row}`, f(`IF(SlipReady=1,IF(SlipNet>0,${count},0),0)`), cellBox);
    put(ws, `I${row}`, f(`IF(H${row}=0,"",INDEX(NumberWords,H${row})&"${after}")`), cellBox);
  });
  put(ws, 'G7', 'All of it', { ...cellBox, bold: true });
  put(ws, 'H7', null, cellBox);
  put(
    ws,
    'I7',
    f(
      'IF(SlipReady=1,IF(SlipNet>0,"Rupees "&I2&I3&I4&I5&I6&"Only",IF(SlipNet=0,"Nil","Below zero")),"")',
    ),
    { ...cellBox, bold: true },
  );
  name('$I$7', 'SlipNetWords');
}

/* Salary slip ------------------------------------------------------------------------------- */

/** Nothing shows on the slip until the person's row can be worked out; B2 then says why. */
const ready = (formula: string) => `IF(SlipReady=1,${formula},"")`;
const found = (name: string) => `INDEX(${name},Person)`;
const of = (name: string) => ready(found(name));
const wholeOf = (name: string) => ready(whole(found(name)));
/** Text comes through as text, so an empty cell stays empty and not 0. */
const textOf = (name: string) => ready(`${found(name)}&""`);

function slipSheet(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Salary slip', {
    properties: { defaultRowHeight: 20 },
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      horizontalCentered: true,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      // The library adds the other dollar signs.
      printArea: 'B$4:F$28',
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
  });
  ws.columns = [3, 27, 17, 17, 27, 20].map((width) => ({ width }));

  put(ws, 'B1', 'Employee code', { ...cellBox, bold: true });
  const code = put(ws, 'C1', EXAMPLE_STAFF[0].StaffCode as string, {
    ...cellBox,
    fill: INPUT,
    bold: true,
  });
  code.dataValidation = pick('StaffCode', 'Pick a code that is on the Salary sheet.');
  code.numFmt = TEXT;
  wb.definedNames.add("'Salary slip'!$C$1", 'SlipCode');
  note(ws, 'D1', 'Pick a code, then print or save as PDF. These two rows do not print.');
  put(
    ws,
    'B2',
    f(
      'IF(ISNUMBER(Person),IF(SlipReady=1,INDEX(StaffCheck,Person)&"",IF(INDEX(StaffCheck,Person)&""="","Copy the formulas down to this row of the Salary sheet.",INDEX(StaffCheck,Person))),"Pick a code that is on the Salary sheet once. If it is there, copy the formulas down to its row.")',
    ),
    { size: 9, color: WARNING },
  );

  const wide = (row: number, value: ExcelJS.CellValue, style: Parameters<typeof put>[3]) => {
    ws.mergeCells(`B${row}:F${row}`);
    return put(ws, `B${row}`, value, { align: 'center', ...style });
  };
  wide(4, f('CompanyName&""'), { bold: true, size: 15 });
  ws.getRow(4).height = 26;
  wide(5, f('CompanyAddress&""'), { color: NOTE });
  wide(6, f('"Salary slip for "&SalaryMonth&" "&SalaryYear'), {
    bold: true,
    size: 12,
    fill: HEADER,
  });
  for (const c of ['B', 'C', 'D', 'E', 'F']) ws.getCell(`${c}6`).border = box(thin);
  ws.getRow(6).height = 24;

  const pair = (row: number, left: [string, string], right: [string, string], format?: string) => {
    put(ws, `B${row}`, left[0], { ...cellBox, color: NOTE });
    ws.mergeCells(`C${row}:D${row}`);
    put(ws, `C${row}`, f(left[1]), { ...cellBox, bold: true });
    ws.getCell(`D${row}`).border = box(thin);
    put(ws, `E${row}`, right[0], { ...cellBox, color: NOTE });
    const cell = put(ws, `F${row}`, f(right[1]), { ...cellBox, bold: true });
    if (format) cell.numFmt = format;
  };
  const date = (ref: string) => `IF(${ref}="","",${ref})`;
  pair(7, ['Name', textOf('StaffName')], ['Employee code', 'SlipCode&""']);
  pair(8, ['Designation', textOf('StaffDesignation')], ['Department', textOf('StaffDepartment')]);
  pair(
    9,
    ['Parent or spouse', textOf('StaffRelative')],
    ['Date of joining', ready(date(found('StaffJoined')))],
    DATE,
  );
  pair(10, ['UAN (PF)', textOf('StaffUan')], ['ESI number', textOf('StaffEsiNumber')]);
  pair(
    11,
    ['Bank account, last 4 digits', textOf('StaffBank')],
    ['Payment date', date('PaymentDate')],
    DATE,
  );
  pair(12, ['Days the pay is for', 'PayDays'], ['Days paid', of('DaysCounted')], 'General');
  ws.getCell('C12').numFmt = '0';

  captions(
    ws,
    14,
    ['Earnings', 'Full month (₹)', 'This month (₹)', 'Deductions', 'Amount (₹)'],
    ['B', 'C', 'D', 'E', 'F'],
  );
  const line = (
    row: number,
    [earning, rate, paid]: [string, string | null, string],
    [deduction, taken]: [string, string],
    bold = false,
  ) => {
    put(ws, `B${row}`, earning, { ...cellBox, bold });
    put(ws, `C${row}`, rate ? f(rate) : null, { ...cellBox, bold, align: 'right' });
    put(ws, `D${row}`, f(paid), { ...cellBox, bold, align: 'right' });
    put(ws, `E${row}`, deduction, { ...cellBox, bold });
    put(ws, `F${row}`, f(taken), { ...cellBox, bold, align: 'right' });
  };
  line(15, ['Basic + DA', of('RateBasic'), of('PaidBasic')], ['Provident fund (PF)', of('PaidPf')]);
  line(16, ['House rent allowance (HRA)', of('RateHra'), of('PaidHra')], ['ESI', of('PaidEsi')]);
  line(
    17,
    ['Other allowances', of('RateOther'), of('PaidOther')],
    ['Professional tax', wholeOf('StaffProfTax')],
  );
  line(
    18,
    ['Overtime', null, wholeOf('StaffOvertime')],
    ['Income tax (TDS)', wholeOf('StaffIncomeTax')],
  );
  line(
    19,
    ['Incentives', null, wholeOf('StaffIncentive')],
    ['Loan and other', wholeOf('StaffLoan')],
  );
  line(
    20,
    ['Gross earnings', ready('SUM(C15:C17)'), of('PaidGross')],
    ['Total deductions', of('PaidDeductions')],
    true,
  );

  ws.mergeCells('B21:E21');
  put(ws, 'B21', 'Net pay (gross earnings − total deductions)', {
    ...cellBox,
    bold: true,
    size: 11,
    fill: NET,
  });
  put(ws, 'F21', f(of('PaidNet')), { ...cellBox, bold: true, size: 11, fill: NET, align: 'right' });
  wb.definedNames.add("'Salary slip'!$F$21", 'SlipNet');
  ws.getRow(21).height = 25;
  wide(22, f('SlipNetWords'), { ...cellBox, align: 'left', wrap: true });
  for (const c of ['C', 'D', 'E', 'F']) ws.getCell(`${c}22`).border = box(thin);
  ws.getRow(22).height = 25;

  ws.mergeCells('B24:E24');
  put(ws, 'B24', 'Paid by the employer on top: PF and ESI (₹)', { size: 9, color: NOTE });
  put(ws, 'F24', f(ready(`${found('EmployerPf')}+${found('EmployerEsi')}`)), {
    size: 9,
    color: NOTE,
    align: 'right',
  });

  ws.getRow(27).height = 34;
  put(ws, 'B28', "Employer's signature", { color: NOTE, border: { top: thin } });
  put(ws, 'E28', "Employee's signature", { color: NOTE, border: { top: thin } });
  ws.getCell('F28').border = { top: thin };
  ws.getCell('C28').border = { top: thin };
}

/* Entry point ------------------------------------------------------------------------------- */

/** Stores each formula's result with it, for previews that cannot calculate. */
function storeResults(wb: ExcelJS.Workbook) {
  const read = evaluator(wb);
  const cells: [ExcelJS.Cell, string, unknown][] = [];
  for (const ws of wb.worksheets)
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.formula) cells.push([cell, cell.formula, read(ws.name, cell.address)]);
      }),
    );
  for (const [cell, formula, result] of cells)
    cell.value = { formula, result: result as ExcelJS.CellFormulaValue['result'] };
}

export function buildSalarySlipWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = SITE.name;
  wb.lastModifiedBy = SITE.name;
  wb.title = 'Salary slip and salary sheet';
  // A fixed date, so the same rates always build the same file.
  wb.created = wb.modified = new Date(SITE.ratesVerifiedOn);
  wb.calcProperties.fullCalcOnLoad = true;
  slipSheet(wb);
  staffSheet(wb);
  companySheet(wb);
  listsSheet(wb);
  // Who is on the slip, counted from the first person, and whether their row can be worked out.
  const lists = wb.getWorksheet('Lists')!;
  const helper = (row: number, text: string, id: string, formula: string) => {
    put(lists, `G${row}`, text, cellBox);
    put(lists, `H${row}`, f(formula), cellBox);
    wb.definedNames.add(`Lists!$H$${row}`, id);
  };
  helper(
    9,
    'Row on the slip',
    'Person',
    'IF(SlipCode&""="","",IF(SUMPRODUCT((CodeText=SlipCode&"")*1)=1,MATCH(SlipCode&"",CodeText,0),""))',
  );
  helper(
    10,
    'Row is ready',
    'SlipReady',
    'IF(ISNUMBER(Person),IF(ISNUMBER(INDEX(PaidNet,Person)),1,0),0)',
  );
  storeResults(wb);
  return wb;
}
