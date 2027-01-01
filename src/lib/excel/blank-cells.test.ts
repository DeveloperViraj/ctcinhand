/**
 * People clear a yellow cell as often as they type 0 in it. A spreadsheet's MIN skips an empty cell,
 * so a limit like MIN(A1,50000) turns a cleared amount into the whole 50,000. Every workbook has to
 * give the same answer for both.
 */
import type ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildCalculatorWorkbook } from './calculator-workbook';
import { evaluator } from './evaluate';
import { buildIncomeTaxWorkbook } from './income-tax-workbook';
import { buildSalarySlipWorkbook, STAFF_COLUMNS, STAFF_FIRST_ROW } from './salary-slip-workbook';
import { RESULT } from './sheet-style';

/** Yellow cells that hold a number: "Sheet!C7". */
const amounts = (wb: ExcelJS.Workbook, rows: (sheet: string, row: number) => boolean) => {
  const found: string[] = [];
  for (const ws of wb.worksheets)
    ws.eachRow((row, r) => {
      if (!rows(ws.name, r)) return;
      row.eachCell((cell) => {
        const fill = cell.fill as ExcelJS.FillPattern | undefined;
        if (fill?.fgColor?.argb === RESULT && typeof cell.value === 'number')
          found.push(`${ws.name}!${cell.address}`);
      });
    });
  return found;
};

/** Every result of the workbook, or the error a formula ends in. */
const results = (wb: ExcelJS.Workbook, changes: Record<string, number | null>) => {
  const read = evaluator(wb, changes);
  const all: Record<string, unknown> = {};
  for (const ws of wb.worksheets)
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        if (!cell.formula) return;
        try {
          all[`${ws.name}!${cell.address}`] = read(ws.name, cell.address) ?? 0;
        } catch {
          all[`${ws.name}!${cell.address}`] = 'error';
        }
      }),
    );
  return all;
};

/** An empty "days paid" means the whole month, and a person without a Basic is not worked out. */
const DIFFERENT_ON_PURPOSE = ['StaffDays', 'RateBasic'];
const notOnPurpose = (wb: ExcelJS.Workbook, ref: string) => {
  const [sheet, address] = ref.split('!');
  if (sheet !== 'Salary sheet') return true;
  const { name } = STAFF_COLUMNS[Number(wb.getWorksheet(sheet)!.getCell(address).col) - 1];
  return !DIFFERENT_ON_PURPOSE.includes(name);
};

describe.each([
  ['CTC calculator', buildCalculatorWorkbook, (sheet: string) => sheet === 'Calculator', 8],
  ['income tax calculator', buildIncomeTaxWorkbook, () => true, 16],
  [
    'salary slip',
    buildSalarySlipWorkbook,
    (sheet: string, row: number) => sheet === 'Salary sheet' && row === STAFF_FIRST_ROW,
    6,
  ],
] as const)('a cleared amount in the %s', (_, build, rows, atLeast) => {
  const wb = build();
  const cells = amounts(wb, rows).filter((ref) => notOnPurpose(wb, ref));

  it('is looked for in every amount cell', () => {
    expect(cells.length).toBeGreaterThanOrEqual(atLeast);
  });

  it('counts as 0', { timeout: 30_000 }, () => {
    for (const ref of cells)
      expect(results(wb, { [ref]: null }), ref).toEqual(results(wb, { [ref]: 0 }));
  });
});
