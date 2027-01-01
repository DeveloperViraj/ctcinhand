import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculate, type CalculatorInput } from '../tax/calculate';
import { DEFAULT_INPUT } from '../tax/defaults';
import { computeProfessionalTax } from '../tax/professional-tax';
import {
  buildCalculatorWorkbook,
  CALCULATOR_FILE,
  LIST_FIRST_ROW,
  LIST_ROWS,
  PF_OPTIONS,
  ptStates,
} from './calculator-workbook';
import { evaluator } from './evaluate';
import { asPaste, formulaRows } from './formula-sheet';

let wb: ExcelJS.Workbook;

beforeAll(async () => {
  wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildCalculatorWorkbook().xlsx.writeBuffer());
});

const value = (sheet: string, ref: string) => {
  const cell = wb.getWorksheet(sheet)!.getCell(ref);
  return cell.formula ? cell.result : cell.value;
};

/** The first row with this text in this column. */
const findRow = (sheet: string, column: string, text: string) => {
  let r = 1;
  while (value(sheet, `${column}${r}`) !== text) r += 1;
  return r;
};

describe('the calculator workbook', () => {
  it('is named after the tax year and has its four sheets in order', () => {
    expect(CALCULATOR_FILE).toBe('ctc-calculator-2026-27.xlsx');
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'Calculator',
      'Salary list',
      'Workings',
      'Rates',
    ]);
  });

  it('opens on the figures the site gives for the same salary', () => {
    const result = calculate(DEFAULT_INPUT);
    expect(value('Calculator', 'F15')).toBeCloseTo(result.regimes.new.monthlyTakeHome, 6);
    expect(value('Calculator', 'G13')).toBeCloseTo(result.regimes.new.tax.totalTax, 6);
    expect(value('Calculator', 'G23')).toBeCloseTo(DEFAULT_INPUT.ctc, 6);
    expect(value('Calculator', 'G28')).toBeCloseTo(result.regimes.old.monthlyTakeHome, 6);
  });

  it('stores a result with every formula, so previews that cannot calculate still show figures', () => {
    const missing: string[] = [];
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          if (cell.formula && cell.result === undefined && ws.name !== 'Salary list')
            missing.push(`${ws.name}!${cell.address}`);
        }),
      );
    // The warning line is empty text, which reads back as undefined.
    expect(missing).toEqual(['Calculator!E16']);
  });

  it('uses only names it defines', () => {
    const defined = new Set(wb.definedNames.model.map(({ name }) => name));
    const functions = /^(IF|MIN|MAX|SUM|SUMPRODUCT|LOOKUP|INDEX|MATCH|AND|ISNUMBER)$/;
    const used = new Set<string>();
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          const formula = cell.formula?.replace(/"[^"]*"/g, '') ?? '';
          for (const [word] of formula.matchAll(/[A-Za-z]+(?![A-Za-z]*\d)/g))
            if (word.length > 2 && !functions.test(word)) used.add(word);
        }),
      );
    expect([...used].filter((name) => !defined.has(name) && !/^[A-Z]{1,2}$/.test(name))).toEqual(
      [],
    );
    for (const { ranges } of wb.definedNames.model) expect(ranges).toHaveLength(1);
  });

  it('has a row of formulas for each person on the list', () => {
    const ws = wb.getWorksheet('Salary list')!;
    const last = LIST_FIRST_ROW + LIST_ROWS - 1;
    expect(ws.getCell(`K${LIST_FIRST_ROW}`).formula).toContain('ISNUMBER($B6)');
    expect(ws.getCell(`K${last}`).formula).toContain(`ISNUMBER($B${last})`);
    expect(ws.getCell('B5').formula).toBe(`SUM(B${LIST_FIRST_ROW}:B${last})`);
  });

  it('carries no author other than the site', () => {
    expect(wb.creator).toBe('CTC Salary Calculator');
    expect(wb.lastModifiedBy).toBe('CTC Salary Calculator');
  });
});

describe('the professional tax table', () => {
  it.each(ptStates().filter((s) => s.known))('$label matches the engine at any pay', (state) => {
    const inTable = (monthly: number) =>
      state.bands.findLast((entry) => entry.from <= monthly)!.annual;
    const engine = (monthly: number) =>
      computeProfessionalTax(state.code, {
        monthlyGross: monthly,
        annualBonus: 0,
        age: 30,
        category: 'men',
        liableToIncomeTax: monthly * 12 > 2_50_000,
        city: state.city,
      }).annual;
    for (let monthly = 0; monthly <= 3_00_000; monthly += 499.5)
      expect(inTable(monthly), `at ${monthly}`).toBe(engine(monthly));
    for (const { from } of state.bands.slice(1)) {
      expect(inTable(from)).toBe(engine(from));
      expect(inTable(from - 0.01)).toBe(engine(from - 0.01));
    }
  });
});

describe('the PF options', () => {
  it('splits every option into shares that add up to the whole year', () => {
    for (const { label, low, high, full } of PF_OPTIONS)
      expect(low + high + full).toBeCloseTo(label === 'No PF' ? 0 : 1, 12);
  });
});

describe('the formulas', () => {
  it('work out to the stored result in every cell', () => {
    const read = evaluator(wb);
    const wrong: string[] = [];
    let checked = 0;
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          if (!cell.formula) return;
          checked += 1;
          const got = read(ws.name, cell.address);
          const stored = (cell.result ?? '') as number | string;
          const agrees =
            typeof got === 'number' && typeof stored === 'number'
              ? Math.abs(got - stored) < 0.01
              : got === stored;
          if (!agrees) wrong.push(`${ws.name}!${cell.address}: ${got}, stored ${stored}`);
        }),
      );
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(2_000);
  });

  /**
   * CTCs that sit just either side of a limit at the default structure: ESI (wages of 21,000),
   * professional tax, both PF ceilings, the Rs 12 lakh rebate and its taper, and each surcharge.
   */
  const EDGES = [
    3_60_000, 3_61_000, 4_98_000, 5_03_500, 5_04_500, 5_98_000, 6_02_000, 13_30_000, 13_60_000,
    13_75_000, 13_90_000, 14_30_000, 52_50_000, 53_50_000, 54_00_000, 56_00_000, 1_05_00_000,
    1_07_00_000, 1_10_00_000, 2_09_00_000, 2_13_00_000, 2_20_00_000, 5_20_00_000, 5_40_00_000,
  ];

  /** A repeatable spread of offers: every state, PF option and slab, with and without extras. */
  function cases(count: number) {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
    const percent = (value: number) => ({ unit: 'percent' as const, value });
    const states = ptStates().filter((s) => s.known);
    const found: { input: CalculatorInput; state: string; pf: string }[] = EDGES.map((ctc) => ({
      input: { ...DEFAULT_INPUT, ctc },
      state: 'Karnataka',
      pf: PF_OPTIONS[0].label,
    }));
    while (found.length < count) {
      const state = states[found.length % states.length];
      const pfMode = pick(['ceiling', 'actual', 'none'] as const);
      const input: CalculatorInput = {
        ...DEFAULT_INPUT,
        // From Rs 1.5 lakh to Rs 8 crore, evenly on a log scale.
        ctc: Math.round(1_50_000 * Math.exp(random() * Math.log(533))),
        basic: percent(pick([30, 35, 40, 45, 50, 55, 60])),
        hra: percent(pick([0, 40, 50])),
        variable: percent(pick([0, 0, 5, 10, 20])),
        pfMode,
        employerPfInCtc: random() > 0.35,
        gratuityInCtc: random() > 0.35,
        stateCode: state.code,
        city: state.city ?? pick(['Pune', 'Nagpur']),
        monthlyRent: pick([0, 0, 8_000, 15_000, 30_000, 80_000]),
        ptOverrideMonthly: random() > 0.9 ? 150 : null,
        deductions: {
          sec80C: pick([0, 50_000, 1_50_000, 3_00_000]),
          nps80CCD1B: pick([0, 20_000, 90_000]),
          healthInsurance: pick([0, 18_000, 70_000]),
          selfOccupiedInterest: pick([0, 1_20_000, 3_50_000]),
        },
      };
      const { errors, structure } = calculate(input);
      if (errors.length > 0 || !structure.converged) continue;
      const pf = PF_OPTIONS[{ ceiling: 0, actual: 2, none: 3 }[pfMode]].label;
      found.push({ input, state: state.label, pf });
    }
    return found;
  }

  const yes = (on: boolean) => (on ? 'Yes' : 'No');
  const settings = ({ input, state, pf }: ReturnType<typeof cases>[number]) => ({
    'Calculator!C6': input.basic.value / 100,
    'Calculator!C7': input.hra.value / 100,
    'Calculator!C8': input.variable.value / 100,
    'Calculator!C9': pf,
    'Calculator!C10': yes(input.employerPfInCtc),
    'Calculator!C11': yes(input.gratuityInCtc),
    'Calculator!C12': state,
    'Calculator!C13': input.ptOverrideMonthly === null ? null : input.ptOverrideMonthly * 12,
  });

  // Thousands of formulas: a few seconds on a busy machine.
  it('give what the site gives for 400 different offers', { timeout: 30_000 }, () => {
    for (const offer of cases(400)) {
      const { input } = offer;
      const { sec80C, healthInsurance, selfOccupiedInterest, nps80CCD1B } = input.deductions;
      const read = evaluator(wb, {
        ...settings(offer),
        'Calculator!C5': input.ctc,
        'Calculator!C16': input.monthlyRent,
        'Calculator!C17': yes(input.city !== 'Nagpur'),
        'Calculator!C18': sec80C,
        'Calculator!C19': healthInsurance,
        'Calculator!C20': selfOccupiedInterest,
        'Calculator!C21': nps80CCD1B,
      });
      const r = calculate(input);
      const { new: fresh, old } = r.regimes;
      const a = r.structure.annual;
      const want: Record<string, number> = {
        G6: a.basic,
        G7: a.hra,
        G8: a.special,
        G9: a.grossFixed,
        F10: r.structure.pf.employee,
        F11: r.structure.esi.employee,
        G12: r.professionalTax.annual,
        G13: r.regimes[r.better].tax.totalTax,
        F15: r.regimes[r.better].monthlyTakeHome,
        G19: a.variable,
        G20: input.employerPfInCtc ? a.employerPf : 0,
        G21: a.employerEsi,
        G22: input.gratuityInCtc ? a.gratuity : 0,
        G23: input.ctc,
        F27: fresh.tax.totalTax,
        F28: old.tax.totalTax,
        G27: fresh.monthlyTakeHome,
        G28: old.monthlyTakeHome,
      };
      const about = JSON.stringify(offer);
      for (const [ref, value] of Object.entries(want))
        expect(
          Math.abs((read('Calculator', ref) as number) - value),
          `${ref} ${about}`,
        ).toBeLessThan(0.5);
      expect(read('Calculator', 'E16'), about).toBe('');

      // The same offer as a person on the list.
      const row = LIST_FIRST_ROW + 10;
      const listed = evaluator(wb, { ...settings(offer), [`Salary list!B${row}`]: input.ctc });
      for (const [column, value] of Object.entries({
        E: a.special / 12,
        F: a.grossFixed / 12,
        G: r.structure.pf.employee,
        H: r.structure.esi.employee,
        I: r.professionalTax.annual / 12,
        J: fresh.tax.totalTax / 12,
        K: fresh.monthlyTakeHome,
        L: r.structure.pf.employerTotal,
        N: a.gratuity / 12,
      }))
        expect(
          Math.abs((listed('Salary list', `${column}${row}`) as number) - value),
          `list ${column} ${about}`,
        ).toBeLessThan(0.5);
    }
  });

  it('warn when the parts exceed the CTC or the state has no verified rate', () => {
    const over = evaluator(wb, { 'Calculator!C6': 0.7, 'Calculator!C7': 0.5 });
    expect(over('Calculator', 'E16')).toContain('more than the CTC');
    const unknown = evaluator(wb, { 'Calculator!C12': 'Meghalaya' });
    expect(unknown('Calculator', 'E16')).toContain('no verified professional tax rate');
    const typed = evaluator(wb, { 'Calculator!C12': 'Meghalaya', 'Calculator!C13': 2_500 });
    expect(typed('Calculator', 'E16')).toBe('');
    expect(typed('Calculator', 'G12')).toBe(2_500);
  });

  it('say what to fix when a list choice is cleared or misspelt', () => {
    for (const [cell, typed] of [
      ['C12', null],
      ['C9', null],
      ['C12', 'Karnatka'],
    ] as const)
      expect(evaluator(wb, { [`Calculator!${cell}`]: typed })('Calculator', 'E16')).toContain(
        'Pick a PF option and a state',
      );
  });

  it('follow the Rates sheet in the first row of each table too', () => {
    const meghalaya = findRow('Rates', 'H', 'Meghalaya');
    const typed = evaluator(wb, {
      'Calculator!C12': 'Meghalaya',
      [`Rates!J${meghalaya}`]: 2_400,
    });
    expect(typed('Calculator', 'G12')).toBe(2_400);

    const before = evaluator(wb, { 'Calculator!C5': 30_00_000 })('Calculator', 'F27') as number;
    const after = evaluator(wb, { 'Calculator!C5': 30_00_000, 'Rates!C5': 0.01 });
    // One percent on the first slab's 4,00,000 only, with cess: the slabs above keep their rates.
    expect((after('Calculator', 'F27') as number) - before).toBeCloseTo(4_000 * 1.04, 2);
  });

  it('keep the list going around a CTC that is not a number', () => {
    const read = evaluator(wb, { 'Salary list!B7': '12 LPA' });
    expect(read('Salary list', 'C7')).toBe('Check CTC');
    expect(read('Salary list', 'K7')).toBe('');
    const whole = evaluator(wb);
    expect(read('Salary list', 'K5')).toBeCloseTo(
      (whole('Salary list', 'K5') as number) - (whole('Salary list', 'K7') as number),
      2,
    );
  });

  it('warn above the list about people past its end and about negative allowances', () => {
    expect(evaluator(wb)('Salary list', 'A3')).toBe('');
    expect(
      evaluator(wb, { [`Salary list!B${LIST_FIRST_ROW + LIST_ROWS}`]: 5_00_000 })(
        'Salary list',
        'A3',
      ),
    ).toContain(`first ${LIST_ROWS}`);
    expect(
      evaluator(wb, { 'Calculator!C6': 0.6, 'Calculator!C7': 0.5 })('Salary list', 'A3'),
    ).toContain('below zero');
  });

  it('charge PF of Rs 3,000 a month on the ceiling in force now', () => {
    const read = evaluator(wb, { 'Calculator!C9': PF_OPTIONS[1].label });
    expect(read('Calculator', 'F10')).toBeCloseTo(3_000, 6);
  });
});

describe('the short formula sheet', () => {
  it.each([5_04_100, 8_00_000, 12_00_000, 13_40_000, 18_00_000, 30_00_000, 52_00_000])(
    'agrees with the workbook for a CTC of %d',
    (ctc) => {
      const rows = formulaRows(ctc);
      const read = evaluator(wb, {
        'Calculator!C5': ctc,
        'Calculator!C9': PF_OPTIONS[1].label,
      });
      const shown = (label: string) => rows.find((row) => row.label === label)!.value;
      expect(shown('Special allowance')).toBeCloseTo(read('Calculator', 'G8') as number, 2);
      expect(shown('Income tax with rebate and cess')).toBeCloseTo(
        read('Calculator', 'F27') as number,
        2,
      );
      expect(shown('In-hand salary a month')).toBeCloseTo(read('Calculator', 'G27') as number, 2);
    },
  );

  it('pastes as two columns', () => {
    const lines = asPaste(formulaRows()).split('\n');
    expect(lines).toHaveLength(14);
    expect(lines[0]).toBe('CTC per year\t1200000');
    expect(lines[1]).toBe('Basic pay (50% of CTC)\t=B1*50%');
    for (const line of lines) expect(line.split('\t')).toHaveLength(2);
  });
});
