import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { ESI } from '../tax/esi';
import { computeCodeWages } from '../tax/labour-code-wages';
import { EPF } from '../tax/provident-fund';
import { evaluator } from './evaluate';
import { asPaste, slipFormulaRows } from './formula-sheet';
import {
  buildSalarySlipWorkbook,
  EXAMPLE_STAFF,
  numberWord,
  SLIP_FILE,
  STAFF_COLUMNS,
  STAFF_FIRST_ROW,
  STAFF_ROWS,
} from './salary-slip-workbook';

let wb: ExcelJS.Workbook;
beforeAll(async () => {
  wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildSalarySlipWorkbook().xlsx.writeBuffer());
});

const column = (name: string) => {
  const i = STAFF_COLUMNS.findIndex((c) => c.name === name);
  return wb.getWorksheet('Salary sheet')!.getColumn(i + 1).letter;
};
const at = (name: string, person = 0) => `${column(name)}${STAFF_FIRST_ROW + person}`;

interface Person {
  basic: number;
  hra: number;
  other: number;
  /** Null for a full month. */
  days: number | null;
  overtime: number;
  incentive: number;
  pf: 'Ceiling' | 'Full' | 'No';
  esi: 'Auto' | 'Yes' | 'No' | null;
  profTax: number;
  incomeTax: number;
  loan: number;
}

/** Wages by the site's own rule, with the employer's PF fed back in until it settles. */
function wages(basicDa: number, testedAllowances: number, pf: Person['pf']): number {
  let employerPf = 0;
  let w = 0;
  for (let i = 0; i < 60; i++) {
    w = computeCodeWages({ basicDa, testedAllowances, allowancesAsWages: 0, employerPf }).wages;
    employerPf =
      pf === 'No' ? 0 : EPF.employeeRate * (pf === 'Full' ? w : Math.min(w, EPF.wageCeiling));
  }
  return w;
}

/** The month worked out without the workbook. */
function payslip(p: Person, payDays: number, esiApplies = true) {
  const counted = Math.min(p.days ?? payDays, payDays);
  const [basic, hra, other] = [p.basic, p.hra, p.other].map((x) =>
    Math.round((x * counted) / payDays),
  );
  const gross = basic + hra + other + p.overtime + p.incentive;
  const month = wages(basic, hra + other + p.overtime, p.pf);
  const pfOn = p.pf === 'No' ? 0 : p.pf === 'Full' ? month : Math.min(month, EPF.wageCeiling);
  const pf = Math.round(Number((pfOn * EPF.employeeRate).toFixed(6)));
  const withinLimit = wages(p.basic, p.hra + p.other, p.pf) <= ESI.wageCeiling;
  const covered = esiApplies && p.esi !== 'No' && (p.esi === 'Yes' || withinLimit);
  const up = (rate: number) => (covered ? Math.ceil(Number((month * rate).toFixed(2))) : 0);
  const esi = up(ESI.employeeRate);
  const deductions = pf + esi + p.profTax + p.incomeTax + p.loan;
  return {
    PaidBasic: basic,
    PaidHra: hra,
    PaidOther: other,
    PaidGross: gross,
    PaidPf: pf,
    PaidEsi: esi,
    PaidDeductions: deductions,
    PaidNet: gross - deductions,
    EmployerPf: pf,
    EmployerEsi: up(ESI.employerRate),
  };
}

const typed = (p: Person, person = 0): Record<string, string | number | null> =>
  Object.fromEntries(
    Object.entries({
      RateBasic: p.basic,
      RateHra: p.hra,
      RateOther: p.other,
      StaffDays: p.days,
      StaffOvertime: p.overtime,
      StaffIncentive: p.incentive,
      StaffPf: p.pf,
      StaffEsi: p.esi,
      StaffProfTax: p.profTax,
      StaffIncomeTax: p.incomeTax,
      StaffLoan: p.loan,
    }).map(([name, value]) => [`Salary sheet!${at(name, person)}`, value]),
  );

const asPerson = (e: (typeof EXAMPLE_STAFF)[number]): Person => {
  const n = (name: string) => e[name] as number;
  return {
    basic: n('RateBasic'),
    hra: n('RateHra'),
    other: n('RateOther'),
    days: e.StaffDays as number | null,
    overtime: n('StaffOvertime'),
    incentive: n('StaffIncentive'),
    pf: e.StaffPf as Person['pf'],
    esi: e.StaffEsi as Person['esi'],
    profTax: n('StaffProfTax'),
    incomeTax: n('StaffIncomeTax'),
    loan: n('StaffLoan'),
  };
};

const typical: Person = {
  basic: 18_000,
  hra: 7_200,
  other: 4_800,
  days: null,
  overtime: 0,
  incentive: 0,
  pf: 'Ceiling',
  esi: 'Auto',
  profTax: 200,
  incomeTax: 0,
  loan: 0,
};

describe('the salary slip workbook', () => {
  it('opens on the slip and has its four sheets in order', () => {
    expect(SLIP_FILE).toBe('salary-slip-format.xlsx');
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'Salary slip',
      'Salary sheet',
      'Company',
      'Lists',
    ]);
  });

  it('stores the right result with every formula', () => {
    const read = evaluator(wb);
    let count = 0;
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          if (!cell.formula) return;
          count += 1;
          expect(cell.result ?? '', `${ws.name}!${cell.address}`).toEqual(
            read(ws.name, cell.address) ?? '',
          );
        }),
      );
    expect(count).toBeGreaterThan(STAFF_ROWS * 12);
  });

  it('names only cells that exist, and uses only names it defines', () => {
    const names = new Set(wb.definedNames.model.map((n) => n.name));
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          const words = (cell.formula ?? '').replace(/"[^"]*"/g, '').match(/\b[A-Z][a-z]\w+/g);
          for (const word of words ?? []) expect(names, `${cell.address}: ${word}`).toContain(word);
        }),
      );
  });

  it('carries no author other than the site', () => {
    expect(wb.creator).toBe('CTC Salary Calculator');
    expect(wb.lastModifiedBy).toBe('CTC Salary Calculator');
  });
});

describe('a month of pay', () => {
  it('matches a separate calculation for the examples, and adds them up', () => {
    const read = evaluator(wb);
    const slips = EXAMPLE_STAFF.map((e) => payslip(asPerson(e), 31));
    slips.forEach((slip, i) => {
      for (const [name, value] of Object.entries(slip))
        expect(read('Salary sheet', at(name, i)), `${i} ${name}`).toBe(value);
    });
    for (const name of Object.keys(slips[0]) as (keyof (typeof slips)[0])[])
      expect(read('Salary sheet', `${column(name)}5`), name).toBe(
        slips.reduce((sum, slip) => sum + slip[name], 0),
      );
  });

  it('matches it for 400 other people too', { timeout: 30_000 }, () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const upTo = (max: number, step = 1) => Math.floor((random() * max) / step) * step;
    for (let i = 0; i < 400; i++) {
      const p: Person = {
        // Small salaries often, so that the ESI limit is crossed both ways.
        basic: 3_000 + upTo(i % 2 ? 24_000 : 1_50_000, 50),
        hra: upTo(i % 2 ? 15_000 : 80_000, 50),
        other: upTo(i % 2 ? 20_000 : 1_00_000, 50),
        days: i % 3 ? null : upTo(32, 0.5),
        overtime: i % 4 ? 0 : upTo(6_000),
        incentive: i % 5 ? 0 : upTo(40_000),
        pf: (['Ceiling', 'Full', 'No'] as const)[upTo(3)],
        esi: (['Auto', null, 'Yes', 'No'] as const)[upTo(4)],
        profTax: 200,
        incomeTax: upTo(5_000),
        loan: upTo(3_000),
      };
      const [basis, days] = (
        [
          ['Days in the month', 31],
          ['30 days', 30],
          ['26 days', 26],
        ] as const
      )[upTo(3)];
      const esiApplies = random() > 0.2;
      const read = evaluator(wb, {
        ...typed(p),
        'Company!C12': basis,
        'Company!C18': esiApplies ? 'Yes' : 'No',
      });
      for (const [name, value] of Object.entries(payslip(p, days, esiApplies)))
        expect(read('Salary sheet', at(name)), `${name} of ${JSON.stringify(p)}`).toBe(value);
    }
  });

  it('keeps ESI for someone exactly at the limit, and drops it a rupee above', () => {
    const esi = (basic: number) =>
      evaluator(wb, typed({ ...typical, basic, hra: 0, other: 0 }))('Salary sheet', at('PaidEsi'));
    expect(esi(21_000)).toBe(158);
    expect(esi(21_001)).toBe(0);
  });

  it('counts the days of each month, leap years included', () => {
    const days = (month: string, year: number) =>
      evaluator(wb, { 'Company!C9': month, 'Company!C10': year })('Company', 'C13');
    expect([days('February', 2027), days('February', 2028), days('April', 2027)]).toEqual([
      28, 29, 30,
    ]);
  });

  it('pays a joiner for the days worked on every basis', () => {
    const gross = (days: number, basis: string) =>
      evaluator(wb, {
        ...typed({ ...typical, basic: 26_000, hra: 0, other: 0, days }),
        'Company!C12': basis,
      })('Salary sheet', at('PaidGross'));
    // Joined Monday 18 January: 12 working days, or 14 calendar days.
    expect(gross(12, '26 days')).toBe(12_000);
    expect(gross(14, 'Days in the month')).toBe(11_742);
    expect(gross(0, '30 days')).toBe(0);
  });

  it('keeps ESI on past the limit for someone set to Yes', () => {
    const esi = (choice: Person['esi']) =>
      evaluator(wb, typed({ ...typical, basic: 24_000, hra: 0, other: 0, esi: choice }))(
        'Salary sheet',
        at('PaidEsi'),
      );
    expect([esi('Auto'), esi(null), esi('Yes'), esi('No')]).toEqual([0, 0, 180, 0]);
  });

  it('counts typed amounts in whole rupees, on the sheet and on the slip', () => {
    const read = evaluator(wb, typed({ ...typical, overtime: 1_250.5, loan: 10.6 }));
    const net = read('Salary sheet', at('PaidNet')) as number;
    expect(Number.isInteger(net)).toBe(true);
    expect(read('Salary slip', 'D18')).toBe(1_251);
    expect(read('Salary slip', 'F19')).toBe(11);
    expect(read('Salary slip', 'F21')).toBe(net);
    expect(read('Salary slip', 'B22')).toMatch(/^Rupees .* Only$/);
  });

  it('says what to fix on a row, and works nothing out until it is fixed', () => {
    const row = (changes: Record<string, string | number | null>, person = 0) => {
      const read = evaluator(
        wb,
        Object.fromEntries(
          Object.entries(changes).map(([name, v]) => [`Salary sheet!${at(name, person)}`, v]),
        ),
      );
      return [
        read('Salary sheet', at('StaffCheck', person)),
        read('Salary sheet', at('PaidNet', person)) !== '',
      ];
    };
    expect(row({})).toEqual(['', true]);
    expect(row({}, 10)).toEqual(['', false]);
    expect(row({ StaffCode: null })).toEqual(['Add an employee code', true]);
    expect(row({ StaffCode: 'E002' })).toEqual(['Two people have this code', true]);
    expect(row({ StaffDays: 40 })).toEqual(['More days than the month has', true]);
    expect(row({ StaffLoan: 20_000 })).toEqual(['Deductions are over half of the pay', true]);
    expect(row({ StaffLoan: 2_00_000 })).toEqual(['Net pay is below zero', true]);
    for (const [changes, text] of [
      [{ RateBasic: null }, 'Type the basic pay'],
      [{ StaffPf: null }, 'Pick Ceiling, Full or No for PF'],
      [{ StaffPf: 'Yes' }, 'Pick Ceiling, Full or No for PF'],
      [{ StaffEsi: 'Maybe' }, 'Pick Auto, Yes or No for ESI'],
      ...[
        'RateBasic',
        'RateHra',
        'RateOther',
        'StaffDays',
        'StaffOvertime',
        'StaffIncentive',
        'StaffProfTax',
        'StaffIncomeTax',
        'StaffLoan',
      ].map((name) => [{ [name]: '1250' }, 'An amount or the days are text, not a number']),
    ] as [Record<string, string | null>, string][])
      expect(row(changes), JSON.stringify(changes)).toEqual([text, false]);
    expect(row({ StaffName: 'New', StaffCode: 'E011' }, 10)).toEqual(['Type the basic pay', false]);
  });
});

describe('the slip', () => {
  const slip = (code: string | number | null, changes = {}) => {
    const read = evaluator(wb, { 'Salary slip!C1': code, ...changes });
    return (ref: string) => read('Salary slip', ref);
  };
  /** Every cell a reader could take a figure from. */
  const AMOUNTS = [15, 16, 17, 18, 19, 20]
    .flatMap((r) => [`C${r}`, `D${r}`, `F${r}`])
    .concat('F21');

  it('puts each figure on its own line', () => {
    // A different amount in every place, so that no two lines can be swapped unnoticed.
    const person: Person = {
      basic: 15_500,
      hra: 4_340,
      other: 2_170,
      days: 30,
      overtime: 611,
      incentive: 1_722,
      pf: 'Ceiling',
      esi: 'Auto',
      profTax: 203,
      incomeTax: 104,
      loan: 1_305,
    };
    const expected = payslip(person, 31);
    const read = slip('E002', typed(person, 1));
    const lines = {
      C15: 15_500,
      C16: 4_340,
      C17: 2_170,
      C20: 22_010,
      D15: expected.PaidBasic,
      D16: expected.PaidHra,
      D17: expected.PaidOther,
      D18: 611,
      D19: 1_722,
      D20: expected.PaidGross,
      F15: expected.PaidPf,
      F16: expected.PaidEsi,
      F17: 203,
      F18: 104,
      F19: 1_305,
      F20: expected.PaidDeductions,
      F21: expected.PaidNet,
      F24: expected.EmployerPf + expected.EmployerEsi,
      C12: 31,
      F12: 30,
    };
    for (const [ref, value] of Object.entries(lines)) expect(read(ref), ref).toBe(value);
    const sum = (column: string) =>
      [15, 16, 17, 18, 19].reduce((t, r) => t + (read(`${column}${r}`) as number), 0);
    expect(sum('D')).toBe(read('D20'));
    expect(sum('F')).toBe(read('F20'));
    expect(read('B2')).toBe('');
  });

  it('shows the details of the person picked', () => {
    for (const e of EXAMPLE_STAFF) {
      const read = slip(e.StaffCode as string);
      expect(
        ['C7', 'F7', 'C8', 'F8', 'C9', 'F9', 'C10', 'F10', 'C11'].map((ref) => read(ref)),
      ).toEqual([
        e.StaffName,
        e.StaffCode,
        e.StaffDesignation,
        e.StaffDepartment,
        e.StaffRelative,
        e.StaffJoined,
        e.StaffUan,
        e.StaffEsiNumber ?? '',
        e.StaffBank,
      ]);
      expect(read('F11')).toEqual(new Date(Date.UTC(2027, 0, 30)));
    }
  });

  it('finds a code whether it is a number or text', () => {
    const number = { [`Salary sheet!${at('StaffCode')}`]: 101 };
    expect(slip('101', number)('C7')).toBe('Asha Patil');
    expect(slip(101, number)('C7')).toBe('Asha Patil');
  });

  it('stays empty and says why when it cannot be right', () => {
    const clear = (names: string[]) =>
      Object.fromEntries(names.map((name) => [`Salary sheet!${at(name)}`, null]));
    const computed = STAFF_COLUMNS.filter((c) => c.formula).map((c) => c.name);
    const cases: [ReturnType<typeof slip>, string][] = [
      [slip('E999'), 'Pick a code'],
      [slip(null), 'Pick a code'],
      [slip('E001', { [`Salary sheet!${at('StaffCode', 1)}`]: 'E001' }), 'Pick a code'],
      // A row whose formulas were deleted, in full or only where they show.
      [slip('E001', clear(computed)), 'copy the formulas down'],
      [
        slip('E001', clear(computed.filter((name) => name !== 'CodeText'))),
        'Copy the formulas down',
      ],
      [slip('E001', { [`Salary sheet!${at('StaffOvertime')}`]: '-' }), 'text, not a number'],
    ];
    for (const [read, text] of cases) {
      expect(read('B2')).toContain(text);
      for (const ref of [...AMOUNTS, 'C7', 'F9', 'B22', 'F24']) expect(read(ref) ?? '').toBe('');
    }
  });

  it('writes the net pay in words, the Indian way', () => {
    const words = (net: number) => evaluator(wb, { 'Salary slip!F21': net })('Salary slip', 'B22');
    const cases: [number, string][] = [
      [0, 'Nil'],
      [-5, 'Below zero'],
      [7, 'Rupees Seven Only'],
      [20, 'Rupees Twenty Only'],
      [110, 'Rupees One Hundred Ten Only'],
      [26_646, 'Rupees Twenty-Six Thousand Six Hundred Forty-Six Only'],
      [1_00_000, 'Rupees One Lakh Only'],
      [12_34_567, 'Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven Only'],
      [3_00_00_019, 'Rupees Three Crore Nineteen Only'],
      [
        99_99_99_999,
        'Rupees Ninety-Nine Crore Ninety-Nine Lakh Ninety-Nine Thousand Nine Hundred Ninety-Nine Only',
      ],
    ];
    for (const [net, text] of cases) expect(words(net)).toBe(text);
    expect(new Set(Array.from({ length: 99 }, (_, i) => numberWord(i + 1))).size).toBe(99);
  });
});

describe('the formulas to paste', () => {
  it('agree with the workbook for the same person', () => {
    const rows = slipFormulaRows();
    const value = (label: string) => rows.find((r) => r.label === label)!.value;
    const expected = payslip({ ...typical, days: 30 }, 31);
    expect(value('Gross earnings')).toBe(expected.PaidGross);
    expect(value('PF')).toBe(expected.PaidPf);
    expect(value('ESI')).toBe(expected.PaidEsi);
    expect(value('Net pay')).toBe(expected.PaidNet);
    for (const line of asPaste(rows).split('\n')) expect(line.split('\t')).toHaveLength(2);
  });
});
