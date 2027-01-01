/** What the workbooks share besides their look: cell rules, and results stored with the formulas. */

import type ExcelJS from 'exceljs';
import { evaluator } from './evaluate';

/** A dropdown. `source` is a defined name, or the output of `options`. */
export const pick = (
  source: string,
  error = 'Choose one from the list.',
): ExcelJS.DataValidation => ({
  type: 'list',
  allowBlank: true,
  formulae: [source],
  showErrorMessage: true,
  errorTitle: 'Pick from the list',
  error,
});
export const options = (items: readonly string[]) => `"${items.join(',')}"`;

export const upTo = (max: number, error: string): ExcelJS.DataValidation => ({
  type: 'decimal',
  operator: 'between',
  allowBlank: true,
  formulae: [0, max],
  showErrorMessage: true,
  errorTitle: 'Check this number',
  error,
});
export const AMOUNT = upTo(100_00_00_000, 'Type a rupee amount, without commas or words.');

/** One rule for a stretch of cells. Set cell by cell, ExcelJS would write overlapping ranges. */
export function validate(ws: ExcelJS.Worksheet, range: string, rule: ExcelJS.DataValidation) {
  // Missing from ExcelJS's types.
  const { dataValidations } = ws as unknown as {
    dataValidations: { add: (range: string, rule: ExcelJS.DataValidation) => void };
  };
  dataValidations.add(range, rule);
}

/** Stores each formula's result with it, for previews that cannot calculate. */
export function storeResults(wb: ExcelJS.Workbook) {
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
