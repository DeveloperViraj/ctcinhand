package com.ctcsalarycalculator.engine;

import com.ctcsalarycalculator.engine.Rates.RebateRule;
import com.ctcsalarycalculator.engine.Rates.Slab;
import com.ctcsalarycalculator.engine.Rates.SurchargeTier;
import java.util.ArrayList;
import java.util.List;

/** Income tax for one regime: slabs, the s.156 rebate, surcharge with marginal relief, and cess. */
public final class IncomeTax {
  private IncomeTax() {}

  /**
   * @param age age in completed years during the tax year; only changes old-regime slabs
   * @param resident the rebate and the higher old-regime exemption limits apply to residents only
   */
  public record TaxpayerProfile(int age, boolean resident) {
    public static final TaxpayerProfile DEFAULT = new TaxpayerProfile(30, true);
  }

  /**
   * One slab's share of the income.
   *
   * @param to the slab's upper bound, or null for the open-ended top slab
   */
  public record SlabLine(double from, Double to, double rate, double amount, double tax) {}

  /**
   * @param slabTax tax at slab rates before any rebate
   * @param rebate s.156 rebate, including the new-regime marginal relief above Rs 12 lakh
   * @param rebateIsMarginalRelief true when the rebate was the s.156(2)(b) taper, not the full one
   * @param surcharge surcharge actually payable, after marginal relief
   * @param surchargeMarginalRelief amount by which threshold marginal relief cut tax + surcharge
   * @param totalTax income-tax + surcharge + cess, unrounded
   */
  public record Result(
      Regime regime,
      double taxableIncome,
      List<SlabLine> slabs,
      double slabTax,
      double rebate,
      boolean rebateIsMarginalRelief,
      double taxAfterRebate,
      double surchargeRate,
      double surcharge,
      double surchargeMarginalRelief,
      double cess,
      double totalTax) {}

  public static List<Slab> slabsFor(Regime regime, TaxpayerProfile profile) {
    if (regime == Regime.NEW) {
      return Rates.NEW_REGIME_SLABS;
    }
    // Senior and super-senior exemption limits are for resident individuals only.
    if (!profile.resident() || profile.age() < 60) {
      return Rates.OLD_REGIME_BELOW_60;
    }
    return profile.age() >= 80 ? Rates.OLD_REGIME_SUPER_SENIOR : Rates.OLD_REGIME_SENIOR;
  }

  public static List<SlabLine> slabBreakdown(double income, List<Slab> slabs) {
    List<SlabLine> lines = new ArrayList<>();
    double lower = 0;
    for (Slab slab : slabs) {
      if (income <= lower) {
        break;
      }
      double amount = Math.min(income, slab.upTo()) - lower;
      Double to = Double.isInfinite(slab.upTo()) ? null : slab.upTo();
      lines.add(new SlabLine(lower, to, slab.rate(), amount, amount * slab.rate()));
      lower = slab.upTo();
    }
    return lines;
  }

  public static double slabTax(double income, List<Slab> slabs) {
    double sum = 0;
    for (SlabLine line : slabBreakdown(income, slabs)) {
      sum = sum + line.tax();
    }
    return sum;
  }

  /** s.19(1) Table Sl. 2: the flat deduction, but never more than the salary itself. */
  public static double standardDeduction(Regime regime, double grossSalary) {
    return Math.max(0, Math.min(Rates.standardDeduction(regime), grossSalary));
  }

  private record Rebate(double amount, boolean isMarginalRelief) {}

  private static Rebate rebateFor(
      Regime regime, double income, double tax, TaxpayerProfile profile) {
    if (!profile.resident()) {
      return new Rebate(0, false);
    }
    RebateRule rule = Rates.rebate(regime);
    if (income <= rule.incomeLimit()) {
      return new Rebate(Math.min(tax, rule.maxRebate()), false);
    }
    if (rule.marginalRelief()) {
      double excess = income - rule.incomeLimit();
      if (tax > excess) {
        return new Rebate(tax - excess, true);
      }
    }
    return new Rebate(0, false);
  }

  private record BeforeCess(
      double slabTax,
      double rebate,
      boolean rebateIsMarginalRelief,
      double taxAfterRebate,
      double surchargeRate,
      double surcharge,
      double surchargeMarginalRelief) {}

  private static BeforeCess taxAndSurcharge(
      Regime regime, double income, TaxpayerProfile profile) {
    double base = slabTax(income, slabsFor(regime, profile));
    Rebate rebate = rebateFor(regime, income, base, profile);
    double taxAfterRebate = base - rebate.amount();

    SurchargeTier tier = null;
    List<SurchargeTier> tiers = Rates.surcharge(regime);
    for (int i = tiers.size() - 1; i >= 0; i--) {
      if (income > tiers.get(i).above()) {
        tier = tiers.get(i);
        break;
      }
    }
    if (tier == null) {
      return new BeforeCess(
          base, rebate.amount(), rebate.isMarginalRelief(), taxAfterRebate, 0, 0, 0);
    }

    // Marginal relief: tax + surcharge may not exceed the tax + surcharge payable at the threshold
    // itself plus the income by which the threshold is exceeded. Computing the threshold amount
    // recursively keeps this correct for every age-dependent slab set.
    double uncapped = taxAfterRebate * (1 + tier.rate());
    BeforeCess atThreshold = taxAndSurcharge(regime, tier.above(), profile);
    double cap = atThreshold.taxAfterRebate() + atThreshold.surcharge() + (income - tier.above());
    double capped = Math.min(uncapped, cap);

    return new BeforeCess(
        base,
        rebate.amount(),
        rebate.isMarginalRelief(),
        taxAfterRebate,
        tier.rate(),
        capped - taxAfterRebate,
        uncapped - capped);
  }

  public static Result compute(Regime regime, double taxableIncome, TaxpayerProfile profile) {
    double income = Math.max(0, taxableIncome);
    BeforeCess parts = taxAndSurcharge(regime, income, profile);
    // Cess is charged on income-tax + surcharge after both the rebate and the surcharge relief.
    double cess = (parts.taxAfterRebate() + parts.surcharge()) * Rates.CESS_RATE;
    return new Result(
        regime,
        income,
        slabBreakdown(income, slabsFor(regime, profile)),
        parts.slabTax(),
        parts.rebate(),
        parts.rebateIsMarginalRelief(),
        parts.taxAfterRebate(),
        parts.surchargeRate(),
        parts.surcharge(),
        parts.surchargeMarginalRelief(),
        cess,
        parts.taxAfterRebate() + parts.surcharge() + cess);
  }

  public static Result compute(Regime regime, double taxableIncome) {
    return compute(regime, taxableIncome, TaxpayerProfile.DEFAULT);
  }
}
