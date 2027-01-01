/**
 * Short versions of the workbooks, for typing or pasting into a blank sheet: a few rows of plain
 * formulas, label in column A and formula in column B.
 *
 * The CTC one, shown on /ctc-calculator-excel, covers the common case (basic at least half of the CTC, wages above the ESI ceiling, taxable
 * income up to Rs 50 lakh, new regime, PF on the ceiling in force now). The full workbook handles
 * the rest, and the tests hold the two to the same answers.
 */

import ExcelJS from 'exceljs';
import { DEFAULT_INPUT } from '../tax/defaults';
import { ESI } from '../tax/esi';
import { GRATUITY } from '../tax/gratuity';
import { computeProfessionalTax } from '../tax/professional-tax';
import { EPF } from '../tax/provident-fund';
import { CESS_RATE, NEW_REGIME_SLABS, REBATE, STANDARD_DEDUCTION } from '../tax/rates';
import { evaluator } from './evaluate';

export interface FormulaRow {
  label: string;
  /** What to type in column B: an amount, or a formula starting with "=". */
  entry: string;
  /** What it shows for the example CTC. */
  value: number;
}

const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

/** Each slab adds its extra rate to all income above it: "MAX(0,B10-400000)*5%+...". */
function slabFormula(cell: string): string {
  return NEW_REGIME_SLABS.slice(1)
    .map(
      ({ rate }, i) =>
        `MAX(0,${cell}-${NEW_REGIME_SLABS[i].upTo})*${percent(rate - NEW_REGIME_SLABS[i].rate)}`,
    )
    .join('+');
}

/** Karnataka's yearly amount, which is also the most any state may charge. */
const PROFESSIONAL_TAX = computeProfessionalTax(DEFAULT_INPUT.stateCode, {
  monthlyGross: 1_00_000,
  annualBonus: 0,
  age: DEFAULT_INPUT.age,
  category: 'men',
  liableToIncomeTax: true,
}).annual;

const ENTRIES = (ctc: number): readonly (readonly [label: string, entry: string])[] => [
  ['CTC per year', String(ctc)],
  ['Basic pay (50% of CTC)', '=B1*50%'],
  ['HRA (50% of basic)', '=B2*50%'],
  ['Employer PF', `=12*${percent(EPF.employerRate)}*MIN(B2/12,${EPF.wageCeiling})`],
  ['Gratuity', `=B2/12*${GRATUITY.daysPerYear}/${GRATUITY.workingDaysPerMonth}`],
  ['Special allowance', '=B1-B2-B3-B4-B5'],
  ['Gross salary', '=B2+B3+B6'],
  ['Your PF', '=B4'],
  ['Professional tax', String(PROFESSIONAL_TAX)],
  ['Taxable income, new regime', `=MAX(0,B7-${STANDARD_DEDUCTION.new})`],
  ['Tax by slabs', `=${slabFormula('B10')}`],
  [
    'Income tax with rebate and cess',
    `=IF(B10<=${REBATE.new.incomeLimit},0,MIN(B11,B10-${REBATE.new.incomeLimit}))*${percent(1 + CESS_RATE)}`,
  ],
  ['In-hand salary a year', '=B7-B8-B9-B12'],
  ['In-hand salary a month', '=B13/12'],
];

/** Works the rows out as they stand in columns A and B of a blank sheet. */
function workOut(entries: readonly (readonly [label: string, entry: string])[]): FormulaRow[] {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  entries.forEach(([, entry], i) => {
    ws.getCell(`B${i + 1}`).value = entry.startsWith('=')
      ? { formula: entry.slice(1) }
      : Number(entry);
  });
  const read = evaluator(wb);
  return entries.map(([label, entry], i) => ({
    label,
    entry,
    value: read('Sheet1', `B${i + 1}`) as number,
  }));
}

export const formulaRows = (ctc: number = DEFAULT_INPUT.ctc) => workOut(ENTRIES(ctc));

/**
 * One person's salary slip for a month, shown on /salary-slip-format-excel. It takes Basic + DA as
 * the wages for PF and ESI, which holds while that is more than about 53% of the pay.
 */
export const slipFormulaRows = () =>
  workOut([
    ['Basic pay + DA a month', '18000'],
    ['HRA a month', '7200'],
    ['Other allowances a month', '4800'],
    ['Days in the month', '31'],
    ['Days paid', '30'],
    ['Professional tax', '200'],
    ['Income tax and other deductions', '0'],
    ['Basic pay + DA earned', '=ROUND(B1*B5/B4,0)'],
    ['HRA earned', '=ROUND(B2*B5/B4,0)'],
    ['Other allowances earned', '=ROUND(B3*B5/B4,0)'],
    ['Gross earnings', '=B8+B9+B10'],
    ['PF', `=ROUND(MIN(B8,${EPF.wageCeiling})*${percent(EPF.employeeRate)},0)`],
    ['ESI', `=IF(B1<=${ESI.wageCeiling},ROUNDUP(ROUND(B8*${ESI.employeeRate * 100}%,2),0),0)`],
    ['Total deductions', '=B6+B7+B12+B13'],
    ['Net pay', '=B11-B14'],
  ]);

/** The rows as spreadsheets paste them: a tab between columns, a line per row. */
export const asPaste = (rows: readonly FormulaRow[]) =>
  rows.map(({ label, entry }) => `${label}\t${entry}`).join('\n');
