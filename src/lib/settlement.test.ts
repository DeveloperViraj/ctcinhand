import { describe, expect, it } from 'vitest';
import { dayPay, leaveTaxFree, renderSettlement, settle, type SettlementQuery } from './settlement';

const base = {
  gross: 60_000,
  basic: 30_000,
  daysWorked: 15,
  daysInMonth: 30,
  leaveDays: 12,
  leaveBasis: 'basic30',
  years: 3,
  months: 4,
  employment: 'permanent',
  noticeDays: 0,
  noticeBasis: 'gross30',
  pfMode: 'ceiling',
  otherDues: 0,
  otherDeductions: 0,
} satisfies SettlementQuery;

describe('full and final settlement', () => {
  it('pays the days worked and the leave, less PF', () => {
    const s = settle(base);
    expect(s.salary).toBe(30_000);
    expect(s.leave).toBe(12_000);
    expect(s.gratuity).toBe(0);
    // Half a month of wages, 15,000, at 12%.
    expect(s.pf).toBeCloseTo(1_800, 6);
    expect(s.net).toBeCloseTo(40_200, 6);
  });

  it('adds gratuity once it is due, on Labour Code wages', () => {
    const permanent = settle({ ...base, years: 5, months: 7 });
    expect(permanent.gratuity).toBeCloseTo((30_000 * 15 * 6) / 26, 6);
    // Basic below half the pay counts as half.
    expect(settle({ ...base, basic: 20_000, years: 5, months: 0 }).gratuity).toBeCloseTo(
      (30_000 * 15 * 5) / 26,
      6,
    );
    expect(settle({ ...base, years: 1, months: 0, employment: 'fixed-term' }).gratuity).toBeCloseTo(
      (30_000 * 15) / 26,
      6,
    );
  });

  it('stops PF at the ceiling unless it is paid on full wages', () => {
    const high = { ...base, gross: 2_00_000, basic: 1_00_000, daysWorked: 30 };
    expect(settle(high).pf).toBe(3_000);
    expect(settle({ ...high, pfMode: 'actual' }).pf).toBe(12_000);
    expect(settle({ ...high, pfMode: 'none' }).pf).toBe(0);
  });

  it('prices a day four ways', () => {
    expect(dayPay('basic30', 60_000, 30_000)).toBe(1_000);
    expect(dayPay('basic26', 60_000, 26_000)).toBe(1_000);
    expect(dayPay('gross30', 60_000, 30_000)).toBe(2_000);
    expect(dayPay('gross26', 52_000, 30_000)).toBe(2_000);
  });

  it('frees the least of the four limits on leave from tax', () => {
    expect(leaveTaxFree(12_000, 30_000, 12, 3.3)).toBe(12_000);
    // Paid on gross: only the basic part.
    expect(leaveTaxFree(24_000, 30_000, 12, 3.3)).toBe(12_000);
    // 30 days for each completed year.
    expect(leaveTaxFree(90_000, 30_000, 90, 2.9)).toBe(60_000);
    expect(leaveTaxFree(20_000, 30_000, 20, 0.9)).toBe(0);
    // Ten months of basic, then the lifetime limit.
    expect(leaveTaxFree(5_00_000, 30_000, 400, 20)).toBe(3_00_000);
    expect(leaveTaxFree(60_00_000, 4_00_000, 300, 20)).toBe(25_00_000);
  });

  it('counts everything else as income for the year', () => {
    const s = settle({ ...base, leaveBasis: 'gross30', otherDues: 10_000 });
    expect(s.taxable).toBe(30_000 + 12_000 + 10_000);
  });

  it('shows what is owed when the notice is more than the dues', () => {
    const html = renderSettlement({ ...base, daysWorked: 5, leaveDays: 0, noticeDays: 60 });
    expect(html).toContain('You would owe');
    expect(html).toContain('more than half of the salary due');
    expect(renderSettlement(base)).not.toContain('more than half');
  });

  it('says what to fix instead of showing a wrong figure', () => {
    const cases: [Partial<SettlementQuery>, string][] = [
      [{ gross: null }, 'gross pay'],
      [{ basic: null }, 'basic pay'],
      [{ basic: 70_000 }, 'cannot be more'],
      [{ daysInMonth: 0 }, '28 to 31'],
      [{ daysWorked: 31 }, 'between 0 and 30'],
      [{ daysWorked: NaN }, 'between 0 and 30'],
      [{ months: 12 }, '0 to 11'],
      [{ leaveDays: NaN }, 'plain numbers'],
      [{ otherDues: NaN }, 'plain amounts'],
      [{ otherDeductions: NaN }, 'plain amounts'],
    ];
    for (const [change, text] of cases)
      expect(renderSettlement({ ...base, ...change })).toContain(text);
  });
});
