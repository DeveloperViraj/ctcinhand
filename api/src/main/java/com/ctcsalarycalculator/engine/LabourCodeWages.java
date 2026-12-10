package com.ctcsalarycalculator.engine;

/**
 * "Wages" under the Labour Codes (Code on Wages 2019 s.2(y), Code on Social Security 2020 s.2(88)),
 * in force from 21 November 2025, with the 50% rule: if excluded payments exceed half of all
 * remuneration, the excess is deemed wages for PF, ESI and gratuity. A port of
 * src/lib/tax/labour-code-wages.ts, which explains the interpretation choices.
 */
public final class LabourCodeWages {
  private LabourCodeWages() {}

  public static final double WAGE_RULE_THRESHOLD = 0.5;

  /**
   * Per-month components.
   *
   * @param basicDa basic pay + dearness allowance + retaining allowance
   * @param testedAllowances allowances counted toward the 50% test (HRA, LTA, special by default)
   * @param allowancesAsWages allowances treated as wages in full (the statute's literal reading)
   * @param employerPf employer PF + pension contribution, part of both the test and the total
   */
  public record Components(
      double basicDa, double testedAllowances, double allowancesAsWages, double employerPf) {}

  /**
   * @param wages statutory wages for PF, ESI and gratuity, per month
   * @param addBack amount added to wages because excluded payments exceeded half of remuneration
   * @param remuneration "all remuneration", the base of the 50% test
   * @param excludedPayments payments under clauses (a) to (i) in this model
   * @param excludedShare excludedPayments / remuneration
   */
  public record CodeWages(
      double wages,
      double addBack,
      double remuneration,
      double excludedPayments,
      double excludedShare) {}

  public static CodeWages compute(Components c) {
    double inWages = c.basicDa() + c.allowancesAsWages();
    double excludedPayments = c.testedAllowances() + c.employerPf();
    double remuneration = inWages + excludedPayments;
    double addBack = Math.max(0, excludedPayments - WAGE_RULE_THRESHOLD * remuneration);
    return new CodeWages(
        inWages + addBack,
        addBack,
        remuneration,
        excludedPayments,
        remuneration > 0 ? excludedPayments / remuneration : 0);
  }
}
