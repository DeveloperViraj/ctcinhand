package com.ctcsalarycalculator.engine;

import com.ctcsalarycalculator.engine.LabourCodeWages.CodeWages;

/**
 * Resolves an annual CTC into salary components and statutory employer costs.
 *
 * <p>CTC = fixed pay (basic, HRA, LTA, special allowance) + variable pay + employer NPS + employer
 * PF, ESI and gratuity (each if counted in CTC). Employer PF, ESI and gratuity depend on Labour Code
 * wages, which depend on the allowances, which (when special allowance balances the CTC) depend on
 * those same costs. The dependency is weak, so a short fixed-point iteration converges to well under
 * a paisa. A port of src/lib/tax/structure.ts.
 */
public final class SalaryStructure {
  private SalaryStructure() {}

  private static final int MAX_ITERATIONS = 100;
  private static final double TOLERANCE = 1e-7;

  /**
   * All amounts annual.
   *
   * @param specialAllowanceAnnual a fixed amount, or null to absorb whatever CTC remains
   * @param specialAllowanceAsWages treat special allowance as wages in full instead of testing it
   */
  public record Input(
      double ctcAnnual,
      double basicAnnual,
      double hraAnnual,
      double ltaAnnual,
      double variableAnnual,
      double employerNpsAnnual,
      Double specialAllowanceAnnual,
      PfMode pfMode,
      boolean employerPfInCtc,
      boolean employerEsiInCtc,
      boolean gratuityInCtc,
      boolean specialAllowanceAsWages,
      boolean disabled) {}

  /**
   * @param grossFixed fixed pay through payroll: basic + HRA + LTA + special
   * @param ctcComponents sum of every CTC component as resolved
   */
  public record Annual(
      double basic,
      double hra,
      double lta,
      double special,
      double variable,
      double employerNps,
      double employerPf,
      double employerEsi,
      double gratuity,
      double grossFixed,
      double ctcComponents) {}

  /**
   * @param wages per-month Labour Code wages for the statutory calculations
   * @param unallocated ctcAnnual - ctcComponents; zero (within a rupee) for a valid structure
   */
  public record Resolved(
      Input input,
      Annual annual,
      CodeWages wages,
      ProvidentFund.Result pf,
      Esi.Result esi,
      double unallocated,
      boolean converged) {}

  public static Resolved resolve(Input input) {
    double fixedExceptSpecial = input.basicAnnual() + input.hraAnnual() + input.ltaAnnual();
    double nonStatutory = input.variableAnnual() + input.employerNpsAnnual();
    boolean balance = input.specialAllowanceAnnual() == null;

    double employerPfAnnual = 0;
    double employerEsiAnnual = 0;
    double gratuityAnnual = 0;
    double special = 0;
    CodeWages wages = null;
    ProvidentFund.Result pf = null;
    Esi.Result esi = null;
    boolean converged = false;

    for (int i = 0; i < MAX_ITERATIONS; i++) {
      double inCtc =
          (input.employerPfInCtc() ? employerPfAnnual : 0)
              + (input.employerEsiInCtc() ? employerEsiAnnual : 0)
              + (input.gratuityInCtc() ? gratuityAnnual : 0);

      special =
          balance
              ? input.ctcAnnual() - fixedExceptSpecial - nonStatutory - inCtc
              : input.specialAllowanceAnnual();
      double specialForWages = Math.max(0, special);

      wages =
          LabourCodeWages.compute(
              new LabourCodeWages.Components(
                  input.basicAnnual() / 12,
                  (input.hraAnnual()
                          + input.ltaAnnual()
                          + (input.specialAllowanceAsWages() ? 0 : specialForWages))
                      / 12,
                  input.specialAllowanceAsWages() ? specialForWages / 12 : 0,
                  employerPfAnnual / 12));
      pf = ProvidentFund.compute(wages.wages(), input.pfMode());
      esi = Esi.compute(wages.wages(), input.disabled());

      double nextPf = pf.employerTotal() * 12;
      double nextEsi = esi.employer() * 12;
      double nextGratuity = Gratuity.annualProvision(wages.wages());
      double delta =
          Math.max(
              Math.abs(nextPf - employerPfAnnual),
              Math.max(
                  Math.abs(nextEsi - employerEsiAnnual), Math.abs(nextGratuity - gratuityAnnual)));
      employerPfAnnual = nextPf;
      employerEsiAnnual = nextEsi;
      gratuityAnnual = nextGratuity;
      if (delta < TOLERANCE) {
        converged = true;
        break;
      }
    }

    // ESI coverage flips on a threshold, which can make the iteration oscillate for a structure
    // sitting exactly on the ceiling. That is reported rather than hidden.
    double grossFixed = fixedExceptSpecial + special;
    double ctcComponents =
        grossFixed
            + nonStatutory
            + (input.employerPfInCtc() ? employerPfAnnual : 0)
            + (input.employerEsiInCtc() ? employerEsiAnnual : 0)
            + (input.gratuityInCtc() ? gratuityAnnual : 0);

    return new Resolved(
        input,
        new Annual(
            input.basicAnnual(),
            input.hraAnnual(),
            input.ltaAnnual(),
            special,
            input.variableAnnual(),
            input.employerNpsAnnual(),
            employerPfAnnual,
            employerEsiAnnual,
            gratuityAnnual,
            grossFixed,
            ctcComponents),
        wages,
        pf,
        esi,
        input.ctcAnnual() - ctcComponents,
        converged);
  }
}
