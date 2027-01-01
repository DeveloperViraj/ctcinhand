/** The downloadable Excel files, built from the same rates as the site. */
import type { APIRoute, GetStaticPaths } from 'astro';
import type { Workbook } from 'exceljs';
import { buildCalculatorWorkbook, CALCULATOR_FILE } from '../lib/excel/calculator-workbook';
import { buildIncomeTaxWorkbook, INCOME_TAX_FILE } from '../lib/excel/income-tax-workbook';
import { buildSalarySlipWorkbook, SLIP_FILE } from '../lib/excel/salary-slip-workbook';

const BUILDERS: Record<string, () => Workbook> = {
  [CALCULATOR_FILE]: buildCalculatorWorkbook,
  [SLIP_FILE]: buildSalarySlipWorkbook,
  [INCOME_TAX_FILE]: buildIncomeTaxWorkbook,
};

export const getStaticPaths = (() =>
  Object.keys(BUILDERS).map((file) => ({
    params: { workbook: file.replace(/\.xlsx$/, '') },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const buffer = await BUILDERS[`${params.workbook}.xlsx`]().xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  });
};
