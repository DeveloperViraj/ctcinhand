/** The look both Excel files share: Arial, thin black borders, and very little colour. */

import type ExcelJS from 'exceljs';

/* Style ------------------------------------------------------------------------------------- */

export const FONT = 'Arial';
const BLACK = 'FF000000';
/** Column captions. */
export const HEADER = 'FFF9CB9C';
/** The figure you keep. */
export const RESULT = 'FFFFF2CC';
export const NOTE = 'FF444444';
export const LINK = 'FF1155CC';

/** Indian digit grouping (12,34,567) whatever the reader's locale: Excel has no lakh format. */
export const INDIAN = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';

type Edge = Partial<ExcelJS.Border>;
export const thin: Edge = { style: 'thin', color: { argb: BLACK } };
export const medium: Edge = { style: 'medium', color: { argb: BLACK } };
export const box = (edge: Edge): Partial<ExcelJS.Borders> => ({
  top: edge,
  left: edge,
  bottom: edge,
  right: edge,
});

interface CellStyle {
  bold?: boolean;
  size?: number;
  color?: string;
  fill?: string;
  align?: 'left' | 'center' | 'right';
  border?: Partial<ExcelJS.Borders>;
  wrap?: boolean;
}

export function put(
  ws: ExcelJS.Worksheet,
  ref: string,
  value: ExcelJS.CellValue,
  { bold = false, size = 10, color = BLACK, fill, align = 'left', border, wrap = false }: CellStyle,
): ExcelJS.Cell {
  const cell = ws.getCell(ref);
  cell.value = value;
  cell.font = { name: FONT, size, bold, color: { argb: color } };
  if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
  if (border) cell.border = border;
  if (typeof value === 'number' || (value && typeof value === 'object' && 'formula' in value))
    cell.numFmt = INDIAN;
  cell.alignment = {
    vertical: 'middle',
    horizontal: align,
    wrapText: wrap,
    indent: align === 'center' || wrap ? 0 : 1,
  };
  return cell;
}

/* Tables ------------------------------------------------------------------------------------ */

/** A table's title: bold, centred across its columns, in a heavier box, as in a hand-made sheet. */
export function title(
  ws: ExcelJS.Worksheet,
  row: number,
  text: string,
  columns: readonly string[] = ['B', 'C', 'D'],
) {
  ws.mergeCells(`${columns[0]}${row}:${columns.at(-1)}${row}`);
  put(ws, `${columns[0]}${row}`, text, { bold: true, size: 11, align: 'center' });
  for (const c of columns) ws.getCell(`${c}${row}`).border = box(medium);
  ws.getRow(row).height = 24;
}

export function captions(
  ws: ExcelJS.Worksheet,
  row: number,
  labels: readonly string[],
  columns: readonly string[] = ['B', 'C', 'D'],
) {
  labels.forEach((label, i) =>
    put(ws, `${columns[i]}${row}`, label, {
      bold: true,
      fill: HEADER,
      align: 'center',
      border: box(thin),
    }),
  );
  ws.getRow(row).height = 21;
}
