/** The CTC calculator as an Excel file, built from the same rates as the site. */
import type { APIRoute } from 'astro';
import { buildCalculatorWorkbook, CALCULATOR_FILE } from '../lib/excel/calculator-workbook';

export const getStaticPaths = () => [
  { params: { calculator: CALCULATOR_FILE.replace(/\.xlsx$/, '') } },
];

export const GET: APIRoute = async () => {
  const buffer = await buildCalculatorWorkbook().xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  });
};
