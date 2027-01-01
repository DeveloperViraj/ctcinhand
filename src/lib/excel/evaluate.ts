/**
 * Works out a workbook's formulas the way a spreadsheet would: ExcelJS writes formulas but cannot
 * calculate them. The tests and the pages that show a sheet's figures use it. It knows only what
 * our workbooks use (single-column ranges, defined names, and the functions below) and throws on
 * anything else.
 */

import type ExcelJS from 'exceljs';

type Scalar = number | string | boolean | null;
type Value = Scalar | Scalar[];
type Node = (sheet: string) => Value;

const TOKEN =
  /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"]|"")*)"|((?:[A-Za-z ]+!)?\$?[A-Z]{1,2}\$?\d+(?::\$?[A-Z]{1,2}\$?\d+)?)(?![A-Za-z(])|([A-Za-z]+)|(<>|<=|>=|[-+*/&=<>(),%]))/y;

const num = (v: Value): number => {
  if (Array.isArray(v)) throw new Error('a range where one number belongs');
  if (typeof v === 'string') throw new Error(`text where a number belongs: "${v}"`);
  return Number(v ?? 0);
};
const list = (v: Value): Scalar[] => (Array.isArray(v) ? v : [v]);
/**
 * SUM, MIN and MAX skip blanks as a spreadsheet does, in a range and in a cell named on its own: with
 * A1 empty, MIN(A1,50000) is 50000, not 0. Text in a cell named on its own is still an error here,
 * because a spreadsheet would skip it without a word.
 */
const numbers = (values: Value[]) =>
  values.flatMap((v) =>
    Array.isArray(v) ? v.filter((x) => typeof x === 'number') : v === null ? [] : [num(v)],
  );
/** Nothing to compare gives 0, not infinity. */
const extreme = (pick: (...values: number[]) => number) => (args: Value[]) => {
  const found = numbers(args);
  return found.length ? pick(...found) : 0;
};

const same = (a: Scalar, b: Scalar) => {
  const blank = typeof (a ?? b) === 'string' ? '' : 0;
  return (a ?? blank) === (b ?? blank);
};

const OPERATORS: Record<string, (a: Scalar, b: Scalar) => Scalar> = {
  '+': (a, b) => num(a) + num(b),
  '-': (a, b) => num(a) - num(b),
  '*': (a, b) => num(a) * num(b),
  '/': (a, b) => num(a) / num(b),
  '&': (a, b) => `${a ?? ''}${b ?? ''}`,
  '=': same,
  '<>': (a, b) => !same(a, b),
  '<': (a, b) => num(a) < num(b),
  '>': (a, b) => num(a) > num(b),
  '<=': (a, b) => num(a) <= num(b),
  '>=': (a, b) => num(a) >= num(b),
};
const LEVELS = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/']];

/** Away from zero, as a spreadsheet rounds; noise past the twelfth digit is not a fraction. */
const round = (x: number, digits: number, by: (x: number) => number) => {
  const scaled = Number((Math.abs(x) * 10 ** digits).toPrecision(12));
  return (Math.sign(x) * by(scaled)) / 10 ** digits;
};

const each = (a: Value, b: Value, fn: (a: Scalar, b: Scalar) => Scalar): Value => {
  if (!Array.isArray(a) && !Array.isArray(b)) return fn(a, b);
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length)
    throw new Error(`ranges of ${a.length} and ${b.length} cells in one calculation`);
  const length = Math.max(list(a).length, list(b).length);
  const at = (v: Value, i: number) => (Array.isArray(v) ? v[i] : v);
  return Array.from({ length }, (_, i) => fn(at(a, i), at(b, i)));
};

const FUNCTIONS: Record<string, (args: Value[]) => Value> = {
  MIN: extreme(Math.min),
  MAX: extreme(Math.max),
  SUM: (args) => numbers(args).reduce((a, b) => a + b, 0),
  SUMPRODUCT: (args) => {
    if (args.length !== 1) throw new Error('SUMPRODUCT is read with one argument only');
    // A spreadsheet counts bare TRUE and FALSE as 0 here.
    return list(args[0]).reduce<number>((a, b) => a + (typeof b === 'number' ? b : 0), 0);
  },
  ROUND: ([x, digits]) => round(num(x), num(digits), Math.round),
  ROUNDUP: ([x, digits]) => round(num(x), num(digits), Math.ceil),
  INT: ([x]) => Math.floor(num(x)),
  MOD: ([x, by]) => num(x) - num(by) * Math.floor(num(x) / num(by)),
  AND: (args) => args.every(Boolean),
  ISNUMBER: ([x]) => typeof x === 'number',
  INDEX: ([v, i]) => {
    const found = list(v)[num(i) - 1];
    if (found === undefined) throw new Error(`INDEX has no row ${String(i)}`);
    return found;
  },
  MATCH: ([x, v, type]) => {
    if (type !== 0) throw new Error('MATCH without 0 finds the nearest value, not the same one');
    const i = list(v).findIndex((y) => same(x as Scalar, y));
    if (i < 0) throw new Error(`MATCH found no "${String(x)}"`);
    return i + 1;
  },
  LOOKUP: ([x, from, to = from]) => {
    const steps = list(from).map(num);
    if (steps.some((y, i) => i > 0 && y < steps[i - 1]))
      throw new Error('LOOKUP needs a sorted range');
    const i = steps.findLastIndex((y) => y <= num(x));
    if (i < 0) throw new Error(`LOOKUP found nothing up to ${num(x)}`);
    return list(to)[i];
  },
};

const parsed = new Map<string, (host: Host) => Node>();

interface Host {
  cell: (sheet: string, ref: string) => Value;
  name: (name: string) => Value;
}

function parse(source: string): (host: Host) => Node {
  const tokens: { kind: 'number' | 'text' | 'ref' | 'word' | 'mark'; text: string }[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const from = TOKEN.lastIndex;
    const m = TOKEN.exec(source);
    if (!m) throw new Error(`cannot read the formula at "${source.slice(from, from + 20)}"`);
    const kinds = ['number', 'text', 'ref', 'word', 'mark'] as const;
    const k = kinds.findIndex((_, i) => m[i + 1] !== undefined);
    tokens.push({ kind: kinds[k], text: m[k + 1] });
  }

  return (host) => {
    let i = 0;
    const isMark = (text: string) => tokens[i]?.kind === 'mark' && tokens[i].text === text;
    const expect = (text: string) => {
      if (!isMark(text)) throw new Error(`expected ${text} in ${source}`);
      i += 1;
    };
    const level = (n: number): Node => {
      if (n === LEVELS.length) return unary();
      let left = level(n + 1);
      while (tokens[i]?.kind === 'mark' && LEVELS[n].includes(tokens[i].text)) {
        const fn = OPERATORS[tokens[i++].text];
        const [a, b] = [left, level(n + 1)];
        left = (sheet) => each(a(sheet), b(sheet), fn);
      }
      return left;
    };
    const unary = (): Node => {
      if (isMark('-')) {
        i += 1;
        const inner = unary();
        return (sheet) => each(0, inner(sheet), OPERATORS['-']);
      }
      let value = primary();
      while (isMark('%')) {
        i += 1;
        const inner = value;
        value = (sheet) => each(inner(sheet), 100, OPERATORS['/']);
      }
      return value;
    };
    const primary = (): Node => {
      if (isMark('(')) {
        i += 1;
        const inner = level(0);
        expect(')');
        return inner;
      }
      const token = tokens[i++];
      if (!token) throw new Error(`the formula ends early: ${source}`);
      if (token.kind === 'number') return () => Number(token.text);
      if (token.kind === 'text') return () => token.text.replaceAll('""', '"');
      if (token.kind === 'ref') return (sheet) => host.cell(sheet, token.text);
      if (token.kind !== 'word') throw new Error(`unexpected ${token.text} in ${source}`);
      if (!isMark('(')) return () => host.name(token.text);
      expect('(');
      const args: Node[] = [];
      while (!isMark(')')) {
        args.push(level(0));
        if (isMark(')')) break;
        expect(',');
        if (isMark(')')) throw new Error(`empty argument in ${source}`);
      }
      expect(')');
      // Only the branch taken is worked out, so an error in the other one does not matter.
      if (token.text === 'IF') return (sheet) => (args[0](sheet) ? args[1](sheet) : args[2](sheet));
      const fn = FUNCTIONS[token.text];
      if (!fn) throw new Error(`unknown function ${token.text}`);
      return (sheet) => fn(args.map((arg) => arg(sheet)));
    };
    const root = level(0);
    if (i !== tokens.length) throw new Error(`cannot read the end of ${source}`);
    return root;
  };
}

/**
 * A reader for the workbook with some cells typed over: `changes` maps "Sheet!A1" to the new value
 * (null clears the cell). Results are kept, so make a new reader for each set of changes.
 */
export function evaluator(wb: ExcelJS.Workbook, changes: Record<string, Scalar> = {}) {
  const names = new Map(wb.definedNames.model.map(({ name, ranges }) => [name, ranges[0]]));
  const done = new Map<string, Value>();

  const one = (sheet: string, address: string): Scalar => {
    const key = `${sheet}!${address}`;
    if (key in changes) return changes[key];
    const known = done.get(key);
    if (known !== undefined) return known as Scalar;
    const cell = wb.getWorksheet(sheet)!.getCell(address);
    let value: Value;
    if (cell.formula) {
      if (!parsed.has(cell.formula)) parsed.set(cell.formula, parse(cell.formula));
      value = parsed.get(cell.formula)!(host)(sheet);
    } else value = cell.value as Scalar;
    if (Array.isArray(value)) throw new Error(`${key} gives a range, not one value`);
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`${key} = ${value}`);
    done.set(key, value);
    return value;
  };
  const cell = (sheet: string, ref: string): Value => {
    const [place, range] = ref.includes('!') ? ref.replaceAll("'", '').split('!') : [sheet, ref];
    const [from, to] = range.replaceAll('$', '').split(':');
    if (!to) return one(place, from);
    const column = from.replace(/\d/g, '');
    if (to.replace(/\d/g, '') !== column) throw new Error(`${ref} spans columns`);
    const [first, last] = [from, to].map((r) => Number(r.replace(/\D/g, '')));
    return Array.from({ length: last - first + 1 }, (_, i) => one(place, `${column}${first + i}`));
  };
  const host: Host = {
    cell,
    name: (name) => {
      const range = names.get(name);
      if (!range) throw new Error(`no such name: ${name}`);
      return cell('', range);
    },
  };
  return (sheet: string, address: string) => one(sheet, address);
}
