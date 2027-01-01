/**
 * Income tax in spreadsheet formulas, and the Rates-sheet tables they read: the slabs as steps, and
 * the surcharge with what is payable at each threshold, which marginal relief measures from.
 */

import type ExcelJS from 'exceljs';
import { computeIncomeTax } from '../tax/income-tax';
import { SURCHARGE, type Regime, type Slab } from '../tax/rates';
import { box, captions, put, thin, title } from './sheet-style';

export type Prefix = 'New' | 'Old';

const cellBox = { border: box(thin) };
const f = (formula: string, result: number): ExcelJS.CellFormulaValue => ({ formula, result });

/** Names a stretch of one column on the sheet. */
function nameColumn(ws: ExcelJS.Worksheet, column: string, from: number, to: number, id: string) {
  ws.workbook.definedNames.add(`${ws.name}!$${column}$${from}:$${column}$${to}`, id);
}

/* Formulas ---------------------------------------------------------------------------------- */

export const slabTax = (regime: Prefix, income: string) =>
  `SUMPRODUCT((${income}>${regime}From)*(${income}-${regime}From)*${regime}Step)`;

/** New regime: nothing up to the limit, and never more than the income above it. */
export const newAfterRebate = (tax: string, income: string) =>
  `IF(${income}<=NewRebateLimit,${tax}-MIN(${tax},NewRebate),MIN(${tax},${income}-NewRebateLimit))`;

/** Old regime: nothing up to the limit, and all of the tax above it. */
export const oldAfterRebate = (tax: string, income: string) =>
  `IF(${income}<=OldRebateLimit,${tax}-MIN(${tax},OldRebate),${tax})`;

/** Tax and surcharge together, after marginal relief. */
export const withSurcharge = (regime: Prefix, tax: string, income: string) =>
  `MIN(${tax}*(1+LOOKUP(${income},SurchargeFrom,${regime}Surcharge)),LOOKUP(${income},SurchargeFrom,${regime}SurchargeTax)+${income}-LOOKUP(${income},SurchargeFrom))`;

export const withSurchargeAndCess = (regime: Prefix, tax: string, income: string) =>
  `${withSurcharge(regime, tax, income)}*(1+CessRate)`;

/* Tables ------------------------------------------------------------------------------------ */

/** Writes a slab table in columns B to D, named for the formulas, and returns the next free row. */
export function slabTable(
  ws: ExcelJS.Worksheet,
  row: number,
  heading: string,
  table: readonly Slab[],
  prefix: Prefix,
  /** Replaces a slab's fixed start, for a limit that depends on something typed in. */
  startOf: (index: number) => ExcelJS.CellFormulaValue | undefined = () => undefined,
): number {
  const columns = ['B', 'C', 'D'];
  title(ws, row, heading, columns);
  captions(ws, row + 1, ['Income above (₹)', 'Tax rate', 'Added to the rate below'], columns);
  const first = row + 2;
  table.forEach(({ rate }, i) => {
    const at = first + i;
    const below = table[i - 1];
    put(ws, `B${at}`, startOf(i) ?? below?.upTo ?? 0, { ...cellBox, align: 'right' });
    put(ws, `C${at}`, rate, { ...cellBox, align: 'right' }).numFmt = '0%';
    const step = i === 0 ? f(`C${at}`, rate) : f(`C${at}-C${at - 1}`, rate - below.rate);
    put(ws, `D${at}`, step, { ...cellBox, align: 'right' }).numFmt = '0%';
  });
  const last = first + table.length - 1;
  nameColumn(ws, 'B', first, last, `${prefix}From`);
  nameColumn(ws, 'D', first, last, `${prefix}Step`);
  return last + 2;
}

/** Tax and surcharge, before cess, at one income: what marginal relief measures from. */
const beforeCess = (regime: Regime, income: number) => {
  const tax = computeIncomeTax(regime, income);
  return tax.taxAfterRebate + tax.surcharge;
};

/** Writes the surcharge table in columns B to F and returns the next free row. */
export function surchargeTable(ws: ExcelJS.Worksheet, row: number): number {
  const columns = ['B', 'C', 'D', 'E', 'F'];
  title(ws, row, 'Surcharge', columns);
  captions(
    ws,
    row + 1,
    [
      'Income above (₹)',
      'New regime',
      'New: tax at this income',
      'Old regime',
      'Old: tax at this income',
    ],
    columns,
  );
  const first = row + 2;
  const tiers = [0, ...SURCHARGE.old.map((tier) => tier.above)];
  tiers.forEach((above, i) => {
    const at = first + i;
    put(ws, `B${at}`, above, { ...cellBox, align: 'right' });
    for (const [regime, rateColumn, taxColumn, prefix] of [
      ['new', 'C', 'D', 'New'],
      ['old', 'E', 'F', 'Old'],
    ] as const) {
      const rate = SURCHARGE[regime].findLast((tier) => above >= tier.above)?.rate ?? 0;
      put(ws, `${rateColumn}${at}`, rate, { ...cellBox, align: 'right' }).numFmt = '0%';
      const value =
        above === 0
          ? 0
          : f(
              `MIN(${slabTax(prefix, `B${at}`)}*(1+${rateColumn}${at - 1}),${taxColumn}${at - 1}+B${at}-B${at - 1})`,
              beforeCess(regime, above),
            );
      put(ws, `${taxColumn}${at}`, value, { ...cellBox, align: 'right' });
    }
  });
  const last = first + tiers.length - 1;
  nameColumn(ws, 'B', first, last, 'SurchargeFrom');
  nameColumn(ws, 'C', first, last, 'NewSurcharge');
  nameColumn(ws, 'D', first, last, 'NewSurchargeTax');
  nameColumn(ws, 'E', first, last, 'OldSurcharge');
  nameColumn(ws, 'F', first, last, 'OldSurchargeTax');
  return last + 2;
}
