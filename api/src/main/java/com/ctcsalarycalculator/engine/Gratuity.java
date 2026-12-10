package com.ctcsalarycalculator.engine;

/**
 * Gratuity under the Code on Social Security 2020, s.53: 15 days' wages (monthly wages x 15 / 26)
 * for every completed year, or part above six months. Eligible after 5 years, or 1 year for
 * fixed-term employees (paid pro rata). Capped at Rs 20 lakh.
 */
public final class Gratuity {
  private Gratuity() {}

  public static final double DAYS_PER_YEAR = 15;
  public static final double WORKING_DAYS_PER_MONTH = 26;
  public static final double MAXIMUM = 20_00_000;
  public static final double ELIGIBILITY_YEARS_PERMANENT = 5;
  public static final double ELIGIBILITY_YEARS_FIXED_TERM = 1;

  /** Annual provision an employer typically builds into CTC: 15/26 of one month's wages. */
  public static double annualProvision(double monthlyWages) {
    return (Math.max(0, monthlyWages) * DAYS_PER_YEAR) / WORKING_DAYS_PER_MONTH;
  }

  /** @param countedYears years counted for the formula after rounding */
  public record Estimate(
      boolean eligible, double countedYears, double amount, boolean capped, double minimumYears) {}

  /**
   * Estimated gratuity on leaving after {@code yearsOfService} at the given wage. Permanent
   * employees: completed years, a part-year above six months counted as a full year. Fixed-term
   * employees: pro rata on actual service once they have completed one year.
   */
  public static Estimate estimate(
      double monthlyWages, double yearsOfService, EmploymentType employment) {
    double years = Math.max(0, yearsOfService);
    double minimumYears =
        employment == EmploymentType.FIXED_TERM
            ? ELIGIBILITY_YEARS_FIXED_TERM
            : ELIGIBILITY_YEARS_PERMANENT;

    double countedYears;
    if (employment == EmploymentType.FIXED_TERM) {
      countedYears = years;
    } else {
      double whole = Math.floor(years);
      countedYears = years - whole > 0.5 ? whole + 1 : whole;
    }

    boolean eligible = years >= minimumYears;
    double raw = eligible ? annualProvision(monthlyWages) * countedYears : 0;
    return new Estimate(eligible, countedYears, Math.min(raw, MAXIMUM), raw > MAXIMUM, minimumYears);
  }
}
