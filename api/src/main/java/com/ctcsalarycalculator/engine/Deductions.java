package com.ctcsalarycalculator.engine;

/**
 * Chapter VIII deductions and their caps for Tax Year 2026-27 under the Income-tax Act, 2025. The
 * familiar 1961 section numbers are in brackets. All are old-regime only except the employer's NPS
 * contribution.
 */
public final class Deductions {
  private Deductions() {}

  /** s.123 (80C): employee PF, ELSS, life insurance, school fees, principal repayment. */
  public static final double SEC_80C = 1_50_000;
  /** s.124(3) (80CCD(1B)): additional NPS contribution by the employee. */
  public static final double NPS_80CCD_1B = 50_000;
  /** s.126 (80D): self and family, doubled for senior citizens; parents are a separate limit. */
  public static final double HEALTH_INSURANCE_SELF = 25_000;
  public static final double HEALTH_INSURANCE_SELF_SENIOR = 50_000;
  public static final double HEALTH_INSURANCE_PARENTS = 25_000;
  /** s.22(2) (24(b)): interest on a self-occupied house. */
  public static final double SELF_OCCUPIED_INTEREST = 2_00_000;

  /** s.17(1)(h): employer contributions to PF + NPS above this are a taxable perquisite. */
  public static final double EMPLOYER_CONTRIBUTION_PERQUISITE_LIMIT = 7_50_000;

  /**
   * s.124(1)/(2) (80CCD(2)): employer NPS deduction as a share of basic + DA. 14% for Central or
   * State Government employers; for everyone else 14% in the new regime and 10% in the old.
   */
  public static double employerNpsDeductionRate(Regime regime, EmployerType employerType) {
    if (employerType == EmployerType.GOVERNMENT) {
      return 0.14;
    }
    return regime == Regime.NEW ? 0.14 : 0.1;
  }

  /**
   * The user's own claims, all annual.
   *
   * @param sec80C 80C investments other than employee PF, which is added automatically
   * @param healthInsurance s.126 premium, total for self and parents
   */
  public record Inputs(
      double sec80C, double nps80CCD1B, double healthInsurance, double selfOccupiedInterest) {
    public static final Inputs NONE = new Inputs(0, 0, 0, 0);
  }

  /** @param capped true when the cap reduced the claim, so the caller can say so */
  public record Capped(double claimed, double allowed, double cap, boolean capped) {}

  public static Capped applyCap(double claimed, double cap) {
    double value = Math.max(0, claimed);
    return new Capped(value, Math.min(value, cap), cap, value > cap);
  }
}
