import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEDUCTION_CAPS, employerNpsDeductionRate } from '../tax/deductions';
import { computeHraExemption } from '../tax/hra';
import { computeIncomeTax, standardDeduction } from '../tax/income-tax';
import type { Regime } from '../tax/rates';
import { evaluator } from './evaluate';
import { taxFormulaRows } from './formula-sheet';
import {
  AGE_GROUPS,
  buildIncomeTaxWorkbook,
  EMPLOYERS,
  FIRST_LINE,
  INCOME_TAX_FIELDS,
  INCOME_TAX_FILE,
  LEFT_ROW,
  lineRow,
  LINES,
  SAVING_ROW,
  TAX_ROW,
} from './income-tax-workbook';

let wb: ExcelJS.Workbook;
beforeAll(async () => {
  wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildIncomeTaxWorkbook().xlsx.writeBuffer());
});

interface Year {
  AgeGroup: (typeof AGE_GROUPS)[number];
  Employer: (typeof EMPLOYERS)[number];
  GrossSalary: number;
  BasicYear: number;
  HraYear: number;
  EmployerNps: number;
  OtherIncome: number;
  RentPaid: number;
  HraCity: 'Yes' | 'No';
  ProfTax: number;
  OwnPf: number;
  Investments: number;
  OwnNps: number;
  HealthSelf: number;
  HealthParents: number;
  ParentsSenior: 'Yes' | 'No';
  HomeLoanInterest: number;
  OtherDeductions: number;
  TaxPaid: number;
  MonthsLeft: number;
}

const example = Object.fromEntries(
  INCOME_TAX_FIELDS.map(({ name, value }) => [name, value]),
) as unknown as Year;
/** Only a salary: no HRA, deductions or tax paid. */
const plain: Year = {
  ...example,
  HraYear: 0,
  OtherIncome: 0,
  RentPaid: 0,
  ProfTax: 0,
  OwnPf: 0,
  Investments: 0,
  HealthSelf: 0,
  TaxPaid: 0,
};

const at = (name: string) =>
  `Income tax!C${INCOME_TAX_FIELDS.find((field) => field.name === name)!.row}`;
type Typed = Partial<Record<keyof Year, string | number | null>>;
/** The workbook with these cells typed over. */
const sheet = (year: Typed) => {
  const read = evaluator(
    wb,
    Object.fromEntries(Object.entries(year).map(([name, v]) => [at(name), v])),
  );
  return (ref: string) => read('Income tax', ref);
};

/** The year worked out without the workbook, by the site's own engine. */
function year(y: Year, regime: Regime) {
  const profile = {
    age: { 'Under 60': 35, '60 to 79': 65, '80 or more': 82 }[y.AgeGroup],
    resident: true,
  };
  const nps = Math.min(
    y.EmployerNps,
    employerNpsDeductionRate(regime, y.Employer === 'Government' ? 'government' : 'other') *
      y.BasicYear,
  );
  let income = y.GrossSalary - standardDeduction(regime, y.GrossSalary) + y.OtherIncome - nps;
  if (regime === 'old') {
    const city = y.HraCity === 'Yes' ? 'Pune' : 'Nagpur';
    income -=
      computeHraExemption(y.HraYear, y.RentPaid, y.BasicYear, city).exemption +
      y.ProfTax +
      Math.min(y.HomeLoanInterest, DEDUCTION_CAPS.selfOccupiedInterest) +
      Math.min(y.OwnPf + y.Investments, DEDUCTION_CAPS.sec80C) +
      Math.min(y.OwnNps, DEDUCTION_CAPS.nps80CCD1B) +
      Math.min(y.HealthSelf, y.AgeGroup === 'Under 60' ? 25_000 : 50_000) +
      Math.min(y.HealthParents, y.ParentsSenior === 'Yes' ? 50_000 : 25_000) +
      y.OtherDeductions;
  }
  return computeIncomeTax(regime, income, profile);
}

const INCOME_ROW = lineRow('Taxable income');

/** Holds every tax line of both regimes to the engine. */
function check(y: Year) {
  const read = sheet(y);
  const taxes = { new: 0, old: 0 };
  for (const [regime, column] of [
    ['new', 'F'],
    ['old', 'G'],
  ] as const) {
    const tax = year(y, regime);
    const label = `${regime} ${JSON.stringify(y)}`;
    const line = (text: string) => read(`${column}${lineRow(text)}`);
    expect(read(`${column}${INCOME_ROW}`), label).toBeCloseTo(tax.taxableIncome, 4);
    expect(line('Tax by slabs'), label).toBeCloseTo(tax.slabTax, 4);
    expect(line('Less: rebate (87A, now section 156)'), label).toBeCloseTo(tax.rebate, 4);
    expect(line('Add: surcharge, above ₹50 lakh'), label).toBeCloseTo(tax.surcharge, 4);
    expect(line('Add: 4% health and education cess'), label).toBeCloseTo(tax.cess, 4);
    expect(read(`${column}${TAX_ROW}`), label).toBeCloseTo(tax.totalTax, 4);
    taxes[regime] = tax.totalTax;
  }
  return { read, taxes };
}

describe('the income tax workbook', () => {
  it('is named after the tax year and has its three sheets in order', () => {
    expect(INCOME_TAX_FILE).toBe('income-tax-calculator-2026-27.xlsx');
    expect(wb.worksheets.map((ws) => ws.name)).toEqual(['Income tax', 'Slab by slab', 'Rates']);
  });

  it('has the right rule on every cell you fill in, and nowhere else', () => {
    const ws = wb.getWorksheet('Income tax')!;
    for (let row = 1; row <= 40; row++) {
      const field = INCOME_TAX_FIELDS.find((x) => x.row === row);
      const rule = ws.getCell(`C${row}`).dataValidation as ExcelJS.DataValidation | undefined;
      const want = field?.choices ? `"${field.choices.join(',')}"` : (field?.max ?? 100_00_00_000);
      expect(rule?.formulae.at(-1), `C${row}`).toEqual(field && want);
    }
  });

  it('stores the right result with every formula', () => {
    const read = evaluator(wb);
    let formulas = 0;
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          if (!cell.formula) return;
          formulas += 1;
          expect(cell.result ?? '', `${ws.name}!${cell.address}`).toBe(read(ws.name, cell.address));
        }),
      );
    expect(formulas).toBe(115);
  });

  it('opens on the example, and matches the engine for it', () => {
    const { taxes } = check(example);
    expect(taxes.new).toBeCloseTo(89_700, 6);
    expect(taxes.old).toBeCloseTo(1_24_862.4, 6);
  });

  it('matches the engine around every slab, rebate and surcharge edge, at every age', () => {
    const edges = [
      0, 2_50_000, 3_00_000, 4_00_000, 5_00_000, 5_50_000, 8_00_000, 10_00_000, 12_00_000,
      12_70_588, 12_75_000, 16_00_000, 24_00_000, 50_00_000, 51_00_000, 1_00_00_000, 1_02_00_000,
      2_00_00_000, 2_10_00_000, 5_00_00_000, 5_50_00_000,
    ];
    for (const AgeGroup of AGE_GROUPS)
      for (const edge of edges)
        for (const extra of [0, 1, 50_001, 75_001])
          check({ ...plain, AgeGroup, BasicYear: 0, GrossSalary: edge + extra });
  });

  it('matches the engine for 400 other years', () => {
    // A fixed sequence, so a failure can be repeated.
    let seed = 20270101;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const upTo = (max: number) => Math.floor(next() * max);
    const some = (max: number) => (next() < 0.5 ? 0 : upTo(max));
    const pick = <T>(items: readonly T[]) => items[upTo(items.length)];
    for (let i = 0; i < 400; i++) {
      const GrossSalary = upTo(pick([8_00_000, 25_00_000, 1_20_00_000, 7_00_00_000]));
      const BasicYear = Math.floor(GrossSalary * (0.3 + next() * 0.3));
      check({
        AgeGroup: pick(AGE_GROUPS),
        Employer: pick(EMPLOYERS),
        GrossSalary,
        BasicYear,
        HraYear: some(BasicYear / 2),
        EmployerNps: some(BasicYear / 5),
        OtherIncome: some(3_00_000),
        RentPaid: some(9_00_000),
        HraCity: pick(['Yes', 'No']),
        ProfTax: some(2_500),
        OwnPf: some(2_00_000),
        Investments: some(2_00_000),
        OwnNps: some(80_000),
        HealthSelf: some(70_000),
        HealthParents: some(70_000),
        ParentsSenior: pick(['Yes', 'No']),
        HomeLoanInterest: some(4_00_000),
        OtherDeductions: some(50_000),
        TaxPaid: 0,
        MonthsLeft: 3,
      });
    }
  });

  it('shows each deduction on its own line, within its limit', () => {
    const read = sheet({
      ...example,
      AgeGroup: '60 to 79',
      Employer: 'Government',
      EmployerNps: 2_00_000,
      OtherIncome: 11_111,
      OwnPf: 1_40_000,
      Investments: 22_222,
      OwnNps: 61_000,
      HealthSelf: 55_000,
      HealthParents: 26_000,
      HomeLoanInterest: 2_20_000,
      OtherDeductions: 3_333,
    });
    const shown = LINES.slice(0, 11).map(({ label }, i) => [
      label,
      read(`F${FIRST_LINE + i}`),
      read(`G${FIRST_LINE + i}`),
    ]);
    expect(shown).toEqual([
      ['Gross salary', 14_40_000, 14_40_000],
      ['Less: standard deduction', 75_000, 50_000],
      ['Less: HRA exempt from tax', '–', 2_28_000],
      ['Less: professional tax', '–', 2_400],
      ['Add: interest and other income', 11_111, 11_111],
      ['Less: home loan interest', '–', 2_00_000],
      ['Less: 80C (now section 123)', '–', 1_50_000],
      ['Less: extra NPS, 80CCD(1B)', '–', 50_000],
      ["Less: employer's NPS, 80CCD(2)", expect.closeTo(1_00_800, 6), expect.closeTo(1_00_800, 6)],
      ['Less: health insurance, 80D', '–', 75_000],
      ['Less: other deductions', '–', 3_333],
    ]);
  });

  it('splits what is left over the salaries until March', () => {
    const left = (y: Typed) => {
      const read = sheet({ ...example, ...y });
      return [LEFT_ROW, LEFT_ROW + 1, LEFT_ROW + 2].map((r) => read(`F${r}`));
    };
    const close = (got: unknown[], want: (number | string)[]) =>
      want.forEach((w, i) =>
        typeof w === 'number' ? expect(got[i]).toBeCloseTo(w, 6) : expect(got[i]).toBe(w),
      );
    close(left({}), [22_425, 7_475, 0]);
    close(left({ TaxPaid: 1_00_000 }), [0, 0, 10_300]);
    close(left({ MonthsLeft: 0 }), [22_425, '', 0]);
    close(left({ TaxPaid: null, MonthsLeft: null }), [89_700, '', 0]);
    // The old regime's column goes by the old regime's tax.
    const read = sheet(example);
    expect(read(`G${LEFT_ROW}`)).toBeCloseTo(1_24_862.4 - 67_275, 6);
    expect(read(`G${LEFT_ROW + 1}`)).toBeCloseTo((1_24_862.4 - 67_275) / 3, 6);
    expect(sheet({ TaxPaid: 2_00_000 })(`G${LEFT_ROW + 2}`)).toBeCloseTo(75_137.6, 6);
  });

  it('puts the saving under the cheaper regime', () => {
    const saving = (y: Typed) => {
      const read = sheet({ ...example, ...y });
      return [read(`F${SAVING_ROW}`), read(`G${SAVING_ROW}`)];
    };
    expect(saving({})).toEqual([expect.closeTo(35_162.4, 4), '']);
    expect(saving({ GrossSalary: 4_00_000, BasicYear: 0, HraYear: 0 })).toEqual(['', '']);
    const [fresh, old] = saving({
      HomeLoanInterest: 2_00_000,
      Investments: 1_50_000,
      OwnNps: 50_000,
    });
    expect(fresh).toBe('');
    expect(old).toBeGreaterThan(0);
  });

  it('labels each cell as what the formulas take it for', () => {
    const ws = wb.getWorksheet('Income tax')!;
    /** Types into the cell beside this label, and gives the old regime's figure on a line. */
    const typed = (label: RegExp, value: number, line: string) => {
      let row = 1;
      while (!label.test(String(ws.getCell(`B${row}`).value))) row += 1;
      const changes = { [`Income tax!C${row}`]: value, [at('AgeGroup')]: '60 to 79' };
      return evaluator(wb, changes)('Income tax', `G${lineRow(line)}`);
    };
    const health = 'Less: health insurance, 80D';
    // At 60 to 79 the person's own limit is 50,000, and their parents' stays at 25,000.
    expect(typed(/^Health insurance: you/, 99_999, health)).toBe(50_000);
    expect(typed(/^Health insurance: your parents/, 99_999, health)).toBe(25_000 + 18_000);
    expect(typed(/^Home loan interest/, 1_234, 'Less: home loan interest')).toBe(1_234);
    expect(typed(/^Professional tax/, 1_234, 'Less: professional tax')).toBe(1_234);
    expect(typed(/^Your own extra NPS/, 1_234, 'Less: extra NPS, 80CCD(1B)')).toBe(1_234);
    expect(typed(/^Employer's NPS/, 1_234, "Less: employer's NPS, 80CCD(2)")).toBe(1_234);
    expect(typed(/^Other deductions/, 1_234, 'Less: other deductions')).toBe(1_234);

    const rates = wb.getWorksheet('Rates')!;
    const rate = (label: string) => {
      const found: ExcelJS.CellValue[] = [];
      rates.eachRow((row) => {
        if (row.getCell(2).value === label) found.push(row.getCell(3).value);
      });
      expect(found, label).toHaveLength(1);
      return found[0];
    };
    expect(rate('Standard deduction, new regime')).toBe(75_000);
    expect(rate('Standard deduction, old regime')).toBe(50_000);
    expect(rate('Rebate up to this income, new regime')).toBe(12_00_000);
    expect(rate('Largest rebate, new regime')).toBe(60_000);
    expect(rate('Rebate up to this income, old regime')).toBe(5_00_000);
    expect(rate('Largest rebate, old regime')).toBe(12_500);
    expect(rate('80D limit, under 60')).toBe(25_000);
    expect(rate('80D limit, 60 or older')).toBe(50_000);
    expect(rate('80C limit (now section 123)')).toBe(1_50_000);
    expect(rate('80CCD(1B) limit, own extra NPS')).toBe(50_000);
    expect(rate('Home loan interest limit')).toBe(2_00_000);
  });

  it('adds up slab by slab to the same tax', () => {
    const read = evaluator(wb, { [at('GrossSalary')]: 31_00_000, [at('AgeGroup')]: '80 or more' });
    const rows = (from: number, to: number, column: string) =>
      Array.from({ length: to - from + 1 }, (_, i) => read('Slab by slab', `${column}${from + i}`));
    const total = (values: unknown[]) => values.reduce<number>((a, b) => a + (b as number), 0);
    expect(read('Slab by slab', 'B14')).toBe('Old regime, for your age');
    expect(total(rows(5, 11, 'E'))).toBeCloseTo(read('Income tax', `F${INCOME_ROW}`) as number, 6);
    expect(total(rows(5, 11, 'F'))).toBeCloseTo(
      computeIncomeTax('new', read('Income tax', `F${INCOME_ROW}`) as number).slabTax,
      6,
    );
    // From 80 the 5% slab runs from 5 lakh to 5 lakh.
    expect(rows(16, 19, 'B')).toEqual([0, 5_00_000, 5_00_000, 10_00_000]);
    expect(rows(16, 19, 'E').slice(0, 3)).toEqual([5_00_000, 0, 5_00_000]);
  });

  it('works nothing out while a cell cannot be read, and says so', () => {
    const numbers = [...LINES.map((_, i) => FIRST_LINE + i), SAVING_ROW, LEFT_ROW, LEFT_ROW + 1];
    for (const field of INCOME_TAX_FIELDS) {
      const read = sheet({ [field.name]: field.choices ? 'Maybe' : '12000' });
      expect(read('E30'), field.name).toContain('A yellow cell has text');
      if (!field.choices) expect(sheet({ [field.name]: -1 })('E30')).toContain('negative');
      for (const row of numbers)
        for (const column of ['F', 'G'])
          expect(['', '–'], `${field.name} ${column}${row}`).toContain(read(`${column}${row}`));
    }
    expect(sheet({})('E30')).toBe('');
    expect(sheet({ HraYear: 9_00_000 })('E30')).toContain('more than the gross salary');
    expect(sheet({ EmployerNps: 4_50_000 })('E30')).toContain('more than the gross salary');
    for (const BasicYear of [0, null]) {
      expect(sheet({ BasicYear })('E30')).toContain('Type your Basic + DA');
      expect(sheet({ BasicYear, HraYear: 0 })('E30')).toBe('');
      expect(sheet({ BasicYear, HraYear: 0, EmployerNps: 1 })('E30')).toContain('Type your Basic');
    }
  });

  it('counts empty amounts as nothing', () => {
    const empty = Object.fromEntries(
      INCOME_TAX_FIELDS.filter((field) => !field.choices && field.name !== 'GrossSalary').map(
        ({ name }) => [name, null],
      ),
    );
    const read = sheet(empty);
    expect(read('E30')).toBe('');
    expect(read(`F${TAX_ROW}`)).toBeCloseTo(computeIncomeTax('new', 13_65_000).totalTax, 6);
    expect(read(`G${TAX_ROW}`)).toBeCloseTo(computeIncomeTax('old', 13_90_000).totalTax, 6);
  });
});

describe('the income tax formulas to copy', () => {
  it('give the same tax as the example in the file', () => {
    const value = Object.fromEntries(taxFormulaRows().map((row) => [row.label, row.value]));
    expect(value['Income tax, new regime']).toBeCloseTo(year(example, 'new').totalTax, 6);
    expect(value['Income tax, old regime']).toBeCloseTo(year(example, 'old').totalTax, 6);
  });

  it('give the engine’s tax in both regimes up to ₹50 lakh', () => {
    for (let gross = 0; gross <= 50_00_000; gross += 37_500)
      for (const deductions of [0, 2_00_000, 4_50_000]) {
        const value = (label: string) =>
          taxFormulaRows(gross, deductions).find((row) => row.label === label)!.value;
        expect(value('Income tax, new regime'), String(gross)).toBeCloseTo(
          computeIncomeTax('new', gross - 75_000).totalTax,
          4,
        );
        expect(value('Income tax, old regime'), `${gross} ${deductions}`).toBeCloseTo(
          computeIncomeTax('old', gross - 50_000 - deductions).totalTax,
          4,
        );
      }
  });
});
