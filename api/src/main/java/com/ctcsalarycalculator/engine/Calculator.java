package com.ctcsalarycalculator.engine;

import com.ctcsalarycalculator.engine.IncomeTax.TaxpayerProfile;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Top-level calculation: CTC in, both tax regimes out. A pure function of its input, ported line
 * for line from src/lib/tax/calculate.ts so that the two engines agree to the paisa (the
 * differential test checks this on every build).
 */
public final class Calculator {
  private Calculator() {}

  /**
   * @param grossSalary salary chargeable to tax, before exemptions and deductions
   * @param employerContributionPerquisite employer PF and NPS above the Rs 7.5 lakh aggregate
   *     limit, taxed as a perquisite
   * @param annualTakeHome pay actually received: fixed + variable, less employee PF and ESI,
   *     professional tax and income tax
   * @param monthlyTakeHome a typical month's in-hand, without variable pay or February's PT change
   */
  public record RegimeBreakdown(
      Regime regime,
      double grossSalary,
      Hra.Result hraExemption,
      double standardDeduction,
      double professionalTaxDeduction,
      double employerNpsDeduction,
      Deductions.Capped sec80C,
      Deductions.Capped nps80CCD1B,
      Deductions.Capped healthInsurance,
      Deductions.Capped selfOccupiedInterest,
      double employerContributionPerquisite,
      double totalExemptionsAndDeductions,
      double taxableIncome,
      IncomeTax.Result tax,
      double annualTakeHome,
      double monthlyTakeHome) {}

  /** Both regimes, keyed the way the website's JSON is: {"new": ..., "old": ...}. */
  public record Regimes(
      @JsonProperty("new") RegimeBreakdown newRegime,
      @JsonProperty("old") RegimeBreakdown oldRegime) {

    public RegimeBreakdown get(Regime regime) {
      return regime == Regime.NEW ? newRegime : oldRegime;
    }
  }

  /**
   * @param better the regime with the lower total tax
   * @param savingByChoosingBetter annual tax saved by choosing {@code better} over the other
   * @param errors blocking problems; results are not meaningful while this is non-empty
   * @param notices things the user should know that do not invalidate the result
   */
  public record Result(
      CalculatorInput input,
      SalaryStructure.Resolved structure,
      ProfessionalTax.Result professionalTax,
      Gratuity.Estimate gratuityProjection,
      Regimes regimes,
      Regime better,
      double savingByChoosingBetter,
      List<String> errors,
      List<String> notices) {}

  public static Result calculate(CalculatorInput input) {
    List<String> errors = new ArrayList<>();
    List<String> notices = new ArrayList<>();

    double joiningBonus = Math.max(0, input.joiningBonus());
    double ctc = Math.max(0, input.ctc() - joiningBonus);
    if (joiningBonus > 0 && joiningBonus >= input.ctc()) {
      errors.add("The joining bonus is more than the CTC. Enter the CTC including the bonus.");
    }
    double basicAnnual = Math.max(0, input.basic().resolve(ctc));
    double hraAnnual = Math.max(0, input.hra().resolve(basicAnnual));
    double ltaAnnual = Math.max(0, input.lta().resolve(basicAnnual));
    double variableAnnual = Math.max(0, input.variable().resolve(ctc));
    double employerNpsAnnual = Math.max(0, input.employerNps().resolve(basicAnnual));

    SalaryStructure.Resolved structure =
        SalaryStructure.resolve(
            new SalaryStructure.Input(
                ctc,
                basicAnnual,
                hraAnnual,
                ltaAnnual,
                variableAnnual,
                employerNpsAnnual,
                input.specialAllowance() == null
                    ? null
                    : Math.max(0, input.specialAllowance().resolve(ctc)),
                input.pfMode(),
                input.employerPfInCtc(),
                input.employerEsiInCtc(),
                input.gratuityInCtc(),
                input.specialAllowanceAsWages(),
                input.disabled()));
    SalaryStructure.Annual a = structure.annual();

    if (a.special() < -1) {
      errors.add(
          "The components you entered add up to more than your CTC. Reduce one of them, or let"
              + " special allowance absorb the balance.");
    } else if (Math.abs(structure.unallocated()) > 1) {
      errors.add(
          "The components add up to "
              + formatShort(a.ctcComponents())
              + ", which does not match your CTC of "
              + formatShort(ctc)
              + ". "
              + (structure.unallocated() > 0 ? "Assign the remaining" : "Remove the excess")
              + " "
              + formatShort(Math.abs(structure.unallocated()))
              + ".");
    }
    if (!structure.converged()) {
      notices.add(
          "Your salary sits exactly on the ESI wage ceiling, where a small change in structure"
              + " flips ESI on or off. Treat the ESI line as approximate.");
    }

    // Professional tax. The threshold is tested on monthly gross, not on Basic.
    ProfessionalTax.Result ptCalculated =
        ProfessionalTax.compute(
            input.stateCode(),
            new ProfessionalTax.Input(
                a.grossFixed() / 12,
                variableAnnual,
                input.age(),
                input.ptCategory(),
                // Punjab charges only income-tax payers; the basic exemption limit is the lowest
                // threshold at which anyone becomes liable, so it is the safest test to apply.
                a.grossFixed() + variableAnnual > 2_50_000,
                input.city()));
    Double override = input.ptOverrideMonthly();
    ProfessionalTax.Result professionalTax =
        override != null && override >= 0
            ? new ProfessionalTax.Result(
                ProfessionalTax.Status.CALCULATED,
                Collections.nCopies(12, override),
                override * 12,
                ptCalculated.label(),
                "Using the monthly amount you entered.",
                null)
            : ptCalculated;

    if (input.pfMode() == PfMode.CEILING && structure.wages().wages() > 15_000) {
      notices.add(
          "The PF wage ceiling rose from Rs 15,000 to Rs 25,000 a month on 17 September 2026"
              + " (S.O. 5109(E)), so your PF deduction steps up from October. The yearly figures"
              + " here include the change; your monthly in-hand is an average across the year.");
    }
    if (professionalTax.status() == ProfessionalTax.Status.UNVERIFIED && override == null) {
      notices.add(professionalTax.note());
    }
    if (professionalTax.caveat() != null
        && !professionalTax.caveat().isEmpty()
        && override == null) {
      notices.add(professionalTax.caveat());
    }
    if (structure.wages().addBack() > 0) {
      notices.add(
          "Allowances make up more than half your pay, so the excess is counted as wages for PF,"
              + " gratuity and ESI under the Labour Codes, even though it is still paid to you as an"
              + " allowance.");
    }
    if (structure.esi().applicable() && a.grossFixed() / 12 > structure.esi().ceiling()) {
      notices.add(
          "ESI applies even though your gross pay is above "
              + formatShort(structure.esi().ceiling())
              + " a month, because since November 2025 the ceiling is tested on Labour Code wages"
              + " rather than gross pay. Check with your employer.");
    }

    TaxpayerProfile profile = new TaxpayerProfile(input.age(), input.resident());
    Gratuity.Estimate gratuityProjection =
        Gratuity.estimate(
            structure.wages().wages(), input.yearsOfService(), input.employmentType());

    Regimes regimes =
        new Regimes(
            buildRegime(Regime.NEW, input, structure, professionalTax.annual(), profile),
            buildRegime(Regime.OLD, input, structure, professionalTax.annual(), profile));
    double perquisite = regimes.newRegime().employerContributionPerquisite();
    // Below a rupee is floating-point noise from the PF iteration, not a real excess.
    if (perquisite >= 1) {
      notices.add(
          "Your employer's PF and NPS contributions come to "
              + formatShort(a.employerPf() + a.employerNps())
              + " a year, above the Rs 7,50,000 tax-free limit, so the "
              + formatShort(perquisite)
              + " excess is taxed as part of your salary in both regimes. Interest earned on that"
              + " excess is also taxable each year; it is not included here.");
    }

    double newTax = regimes.newRegime().tax().totalTax();
    double oldTax = regimes.oldRegime().tax().totalTax();
    Regime better = newTax <= oldTax ? Regime.NEW : Regime.OLD;
    double savingByChoosingBetter = Math.abs(newTax - oldTax);

    // Caps are enforced in the maths above; this makes it visible rather than silently trimming.
    RegimeBreakdown old = regimes.oldRegime();
    notifyCapped(notices, "80C", old.sec80C(), structure);
    notifyCapped(notices, "NPS 80CCD(1B)", old.nps80CCD1B(), structure);
    notifyCapped(notices, "health insurance", old.healthInsurance(), structure);
    notifyCapped(notices, "home loan interest", old.selfOccupiedInterest(), structure);

    return new Result(
        input,
        structure,
        professionalTax,
        gratuityProjection,
        regimes,
        better,
        savingByChoosingBetter,
        List.copyOf(errors),
        List.copyOf(notices));
  }

  private static void notifyCapped(
      List<String> notices,
      String name,
      Deductions.Capped deduction,
      SalaryStructure.Resolved structure) {
    if (deduction == null || !deduction.capped()) {
      return;
    }
    // 80C includes the employee PF added automatically, which would otherwise look like a typo to
    // someone who entered a smaller figure themselves.
    String because =
        name.equals("80C")
            ? " (including " + formatShort(structure.pf().employee() * 12) + " of provident fund)"
            : "";
    notices.add(
        "Your "
            + name
            + " total of "
            + formatShort(deduction.claimed())
            + because
            + " is above the legal limit, so only "
            + formatShort(deduction.allowed())
            + " has been allowed in the old regime.");
  }

  private static RegimeBreakdown buildRegime(
      Regime regime,
      CalculatorInput input,
      SalaryStructure.Resolved structure,
      double professionalTaxAnnual,
      TaxpayerProfile profile) {
    SalaryStructure.Annual a = structure.annual();
    boolean isOld = regime == Regime.OLD;

    // Employer NPS is part of salary and then deducted under s.124. Employer PF and NPS together
    // are tax-free only up to Rs 7.5 lakh a year; the excess is a perquisite (s.17(1)(h)).
    double employerContributionPerquisite =
        Math.max(
            0,
            a.employerPf() + a.employerNps() - Deductions.EMPLOYER_CONTRIBUTION_PERQUISITE_LIMIT);

    double grossSalary = a.grossFixed() + a.variable() + a.employerNps() + employerContributionPerquisite;

    Hra.Result hraExemption =
        isOld && a.hra() > 0 && input.monthlyRent() > 0
            ? Hra.exemption(a.hra(), input.monthlyRent() * 12, a.basic(), input.city())
            : null;

    double stdDeduction = IncomeTax.standardDeduction(regime, grossSalary);
    double npsRate = Deductions.employerNpsDeductionRate(regime, input.employerType());
    double employerNpsDeduction = Math.min(a.employerNps(), npsRate * a.basic());

    // Employee PF counts toward the s.123 (80C) limit alongside the user's other investments.
    double employeePfAnnual = structure.pf().employee() * 12;
    Deductions.Inputs claims = input.deductions();
    Deductions.Capped sec80C =
        isOld ? Deductions.applyCap(claims.sec80C() + employeePfAnnual, Deductions.SEC_80C) : null;
    Deductions.Capped nps80CCD1B =
        isOld ? Deductions.applyCap(claims.nps80CCD1B(), Deductions.NPS_80CCD_1B) : null;
    Deductions.Capped healthInsurance =
        isOld
            ? Deductions.applyCap(
                claims.healthInsurance(),
                (input.age() >= 60
                        ? Deductions.HEALTH_INSURANCE_SELF_SENIOR
                        : Deductions.HEALTH_INSURANCE_SELF)
                    + Deductions.HEALTH_INSURANCE_PARENTS)
            : null;
    Deductions.Capped selfOccupiedInterest =
        isOld
            ? Deductions.applyCap(claims.selfOccupiedInterest(), Deductions.SELF_OCCUPIED_INTEREST)
            : null;

    double professionalTaxDeduction = isOld ? professionalTaxAnnual : 0;

    double totalExemptionsAndDeductions =
        (hraExemption != null ? hraExemption.exemption() : 0)
            + stdDeduction
            + professionalTaxDeduction
            + employerNpsDeduction
            + (sec80C != null ? sec80C.allowed() : 0)
            + (nps80CCD1B != null ? nps80CCD1B.allowed() : 0)
            + (healthInsurance != null ? healthInsurance.allowed() : 0)
            + (selfOccupiedInterest != null ? selfOccupiedInterest.allowed() : 0);

    double taxableIncome = Math.max(0, grossSalary - totalExemptionsAndDeductions);
    IncomeTax.Result tax = IncomeTax.compute(regime, taxableIncome, profile);

    double annualTakeHome =
        a.grossFixed()
            + a.variable()
            - employeePfAnnual
            - structure.esi().employee() * 12
            - professionalTaxAnnual
            - tax.totalTax();

    return new RegimeBreakdown(
        regime,
        grossSalary,
        hraExemption,
        stdDeduction,
        professionalTaxDeduction,
        employerNpsDeduction,
        sec80C,
        nps80CCD1B,
        healthInsurance,
        selfOccupiedInterest,
        employerContributionPerquisite,
        totalExemptionsAndDeductions,
        taxableIncome,
        tax,
        annualTakeHome,
        (annualTakeHome - a.variable()) / 12);
  }

  /** "Rs 1,23,456": rounded to the rupee, in Indian digit grouping, like en-IN in the browser. */
  static String formatShort(double amount) {
    long rounded = Math.round(amount);
    String digits = Long.toString(Math.abs(rounded));
    StringBuilder grouped = new StringBuilder();
    if (digits.length() <= 3) {
      grouped.append(digits);
    } else {
      String head = digits.substring(0, digits.length() - 3);
      int first = head.length() % 2 == 0 ? 2 : 1;
      grouped.append(head, 0, first);
      for (int i = first; i < head.length(); i += 2) {
        grouped.append(',').append(head, i, i + 2);
      }
      grouped.append(',').append(digits.substring(digits.length() - 3));
    }
    return "Rs " + (rounded < 0 ? "-" : "") + grouped;
  }
}
