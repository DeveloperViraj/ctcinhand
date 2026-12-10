package com.ctcsalarycalculator.engine;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Employees' Provident Fund under the EPF Scheme 2026, on Labour Code wages.
 *
 * <p>The wage ceiling changed mid-year: Rs 15,000 from April to August, Rs 25,000 from October
 * (S.O. 5109(E), 17 September 2026), and September split by days, 16 at the old ceiling and 14 at
 * the new. September's base is the day-weighted average of the capped wage in each part. A port of
 * src/lib/tax/provident-fund.ts.
 */
public final class ProvidentFund {
  private ProvidentFund() {}

  public static final double WAGE_CEILING = 25_000;
  public static final double PREVIOUS_WAGE_CEILING = 15_000;
  public static final double EMPLOYEE_RATE = 0.12;
  public static final double EMPLOYER_RATE = 0.12;
  /** Part of the employer's 12% diverted to the Employees' Pension Scheme. */
  public static final double EPS_RATE = 0.0833;

  private static final int SEPTEMBER_DAYS = 30;
  private static final int DAYS_AT_OLD_CEILING = 16;

  /** One stretch of a wage month at a single ceiling, as a share of the month's days. */
  private record CeilingPart(double ceiling, double share) {}

  /** Each wage month of Tax Year 2026-27, April to March, as the ceilings in force during it. */
  private static final List<List<CeilingPart>> WAGE_MONTHS = wageMonths();

  private static List<List<CeilingPart>> wageMonths() {
    List<List<CeilingPart>> months = new ArrayList<>();
    for (int i = 0; i < 5; i++) {
      months.add(List.of(new CeilingPart(PREVIOUS_WAGE_CEILING, 1)));
    }
    months.add(
        List.of(
            new CeilingPart(PREVIOUS_WAGE_CEILING, (double) DAYS_AT_OLD_CEILING / SEPTEMBER_DAYS),
            new CeilingPart(
                WAGE_CEILING, (double) (SEPTEMBER_DAYS - DAYS_AT_OLD_CEILING) / SEPTEMBER_DAYS)));
    for (int i = 0; i < 6; i++) {
      months.add(List.of(new CeilingPart(WAGE_CEILING, 1)));
    }
    return Collections.unmodifiableList(months);
  }

  /** The day-weighted ceiling for each wage month, April to March (September is Rs 19,666.67). */
  public static final List<Double> CEILING_BY_MONTH =
      WAGE_MONTHS.stream()
          .map(
              month -> {
                double sum = 0;
                for (CeilingPart part : month) {
                  sum = sum + part.share() * part.ceiling();
                }
                return sum;
              })
          .toList();

  /**
   * Monthly figures are averages over the tax year, because the ceiling changed mid-year; times
   * twelve they give the exact annual amounts.
   *
   * @param contributionWage wages the contributions were calculated on, per month (average)
   * @param employerEps employer share going to the pension scheme
   * @param employerEpf employer share credited to the PF account
   * @param employeeByMonth the employee's contribution in each wage month, April to March
   */
  public record Result(
      double contributionWage,
      double employee,
      double employerTotal,
      double employerEps,
      double employerEpf,
      List<Double> employeeByMonth) {}

  private static double cappedWages(double wages, List<CeilingPart> month) {
    double sum = 0;
    for (CeilingPart part : month) {
      sum = sum + part.share() * Math.min(wages, part.ceiling());
    }
    return sum;
  }

  private static double average(List<Double> values) {
    double sum = 0;
    for (double value : values) {
      sum = sum + value;
    }
    return sum / values.size();
  }

  public static Result compute(double monthlyWages, PfMode mode) {
    double wages = Math.max(0, monthlyWages);
    if (mode == PfMode.NONE) {
      return new Result(0, 0, 0, 0, 0, Collections.nCopies(12, 0.0));
    }
    List<Double> pensionBase = WAGE_MONTHS.stream().map(m -> cappedWages(wages, m)).toList();
    List<Double> base =
        mode == PfMode.CEILING ? pensionBase : WAGE_MONTHS.stream().map(m -> wages).toList();
    double contributionWage = average(base);
    double employee = contributionWage * EMPLOYEE_RATE;
    double employerTotal = contributionWage * EMPLOYER_RATE;
    double employerEps = average(pensionBase) * EPS_RATE;
    return new Result(
        contributionWage,
        employee,
        employerTotal,
        employerEps,
        employerTotal - employerEps,
        base.stream().map(b -> b * EMPLOYEE_RATE).toList());
  }
}
