import { describe, expect, it } from 'vitest';
import { lakhs } from './brackets';
import {
  FRESHER_COMPANIES,
  fresherCalculatorLink,
  fresherPay,
  renderFresher,
  type FresherQuery,
} from './fresher';
import { calculate } from './tax/calculate';
import { DEFAULT_INPUT } from './tax/defaults';
import { decodeState, effectiveInput } from './url-state';

const query = (lpa: number, more: Partial<FresherQuery> = {}): FresherQuery => ({
  ctc: lakhs(lpa),
  oneTime: 0,
  variablePercent: 0,
  stateCode: DEFAULT_INPUT.stateCode,
  city: DEFAULT_INPUT.city,
  ...more,
});

const offers = FRESHER_COMPANIES.flatMap((c) =>
  c.packages.map((p) => ({ name: `${c.name} ${p.role}`, ...p })),
);

describe('fresher offers', () => {
  it.each(offers)('$name: the parts add up to a twelfth of the package', ({ lpa, oneTime = 0 }) => {
    for (const variablePercent of [0, 10, 25, 60]) {
      const pay = fresherPay(query(lpa, { oneTime, variablePercent }))!;
      const parts = pay.monthly + pay.rest.reduce((sum, r) => sum + r.amount, 0);
      expect(Math.abs(parts - lakhs(lpa) / 12)).toBeLessThan(1);
    }
  });

  it('gives the figure the rest of the site gives', () => {
    const site = calculate({ ...DEFAULT_INPUT, ctc: lakhs(4) });
    expect(fresherPay(query(4))!.monthly).toBeCloseTo(site.regimes[site.better].monthlyTakeHome, 6);
  });

  it('pays the same each month with a one-time bonus as without it', () => {
    expect(fresherPay(query(5.4, { oneTime: 1_40_000 }))!.monthly).toBeCloseTo(
      fresherPay(query(4))!.monthly,
      6,
    );
  });

  it('opens the calculator on the same monthly figure', () => {
    for (const q of [
      query(3.36),
      query(5.4, { oneTime: 1_40_000 }),
      query(7, { variablePercent: 10, stateCode: 'MH', city: 'Pune' }),
    ]) {
      const link = fresherCalculatorLink(q);
      const result = calculate(effectiveInput(decodeState(link.slice(link.indexOf('?')))));
      expect(result.regimes[result.better].monthlyTakeHome).toBeCloseTo(fresherPay(q)!.monthly, 6);
    }
  });

  it('mentions the PF ceiling only where it changes the deduction', () => {
    expect(fresherPay(query(3.36))!.pfNow).toBeNull();
    expect(fresherPay(query(7))!.pfNow).toBe(3_000);
    expect(renderFresher(query(7))).toContain('ceiling in force now');
  });

  it('asks for what is missing instead of showing a wrong salary', () => {
    expect(renderFresher(query(4, { ctc: null }))).toContain('Enter the package');
    // 3.36 typed without the L is not a yearly package.
    expect(renderFresher(query(4, { ctc: 3.36 }))).toContain('Enter the package');
    expect(renderFresher(query(4, { oneTime: lakhs(4) }))).toContain('less than the package');
    expect(renderFresher(query(4, { variablePercent: 100 }))).toContain('less than 100%');
  });
});
