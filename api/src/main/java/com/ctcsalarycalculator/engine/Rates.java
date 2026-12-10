package com.ctcsalarycalculator.engine;

import java.util.List;

/**
 * Statutory figures for Tax Year 2026-27 (FY 2026-27, 1 April 2026 to 31 March 2027).
 *
 * <p>A port of src/lib/tax/rates.ts, which cites the provision behind every constant: the
 * Income-tax Act, 2025, Finance Act 2026 and the Income-tax Rules 2026. Re-verify everything here
 * after Union Budget 2027 before reusing it for Tax Year 2027-28.
 */
public final class Rates {
  private Rates() {}

  public static final String TAX_YEAR = "2026-27";

  /** An upper bound of infinity marks the open-ended top slab. Rates are fractions. */
  public record Slab(double upTo, double rate) {}

  /** New regime, Income-tax Act 2025 s.202(1) Table. Same for every age. */
  public static final List<Slab> NEW_REGIME_SLABS =
      List.of(
          new Slab(4_00_000, 0),
          new Slab(8_00_000, 0.05),
          new Slab(12_00_000, 0.1),
          new Slab(16_00_000, 0.15),
          new Slab(20_00_000, 0.2),
          new Slab(24_00_000, 0.25),
          new Slab(Double.POSITIVE_INFINITY, 0.3));

  /** Old regime, Finance Act 2026 First Schedule Part I-B Paragraph A: below 60 and non-residents. */
  public static final List<Slab> OLD_REGIME_BELOW_60 =
      List.of(
          new Slab(2_50_000, 0),
          new Slab(5_00_000, 0.05),
          new Slab(10_00_000, 0.2),
          new Slab(Double.POSITIVE_INFINITY, 0.3));

  /** Old regime, resident senior citizen, 60 to 79. */
  public static final List<Slab> OLD_REGIME_SENIOR =
      List.of(
          new Slab(3_00_000, 0),
          new Slab(5_00_000, 0.05),
          new Slab(10_00_000, 0.2),
          new Slab(Double.POSITIVE_INFINITY, 0.3));

  /** Old regime, resident super senior citizen, 80 and above. */
  public static final List<Slab> OLD_REGIME_SUPER_SENIOR =
      List.of(
          new Slab(5_00_000, 0),
          new Slab(10_00_000, 0.2),
          new Slab(Double.POSITIVE_INFINITY, 0.3));

  /** Standard deduction: Income-tax Act 2025 s.19(1) Table Sl. 2, capped at the salary itself. */
  public static double standardDeduction(Regime regime) {
    return regime == Regime.NEW ? 75_000 : 50_000;
  }

  /**
   * Rebate, s.156 (formerly s.87A), resident individuals only. With marginal relief (new regime
   * only), tax above the limit may not exceed the income in excess of the limit.
   */
  public record RebateRule(double incomeLimit, double maxRebate, boolean marginalRelief) {}

  public static RebateRule rebate(Regime regime) {
    return regime == Regime.NEW
        ? new RebateRule(12_00_000, 60_000, true)
        : new RebateRule(5_00_000, 12_500, false);
  }

  /** A surcharge tier applies when total income EXCEEDS its threshold. */
  public record SurchargeTier(double above, double rate) {}

  private static final List<SurchargeTier> NEW_SURCHARGE =
      List.of(
          new SurchargeTier(50_00_000, 0.1),
          new SurchargeTier(1_00_00_000, 0.15),
          // No 37% tier for s.202 taxpayers: 25% applies to everything above Rs 2 crore.
          new SurchargeTier(2_00_00_000, 0.25));

  private static final List<SurchargeTier> OLD_SURCHARGE =
      List.of(
          new SurchargeTier(50_00_000, 0.1),
          new SurchargeTier(1_00_00_000, 0.15),
          new SurchargeTier(2_00_00_000, 0.25),
          new SurchargeTier(5_00_00_000, 0.37));

  public static List<SurchargeTier> surcharge(Regime regime) {
    return regime == Regime.NEW ? NEW_SURCHARGE : OLD_SURCHARGE;
  }

  /** Health and Education Cess: Finance Act 2026 s.3(15). 4% of income-tax plus surcharge. */
  public static final double CESS_RATE = 0.04;
}
