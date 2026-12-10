package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.api.web.ApiException;
import com.ctcsalarycalculator.engine.Cities;
import com.ctcsalarycalculator.engine.Deductions;
import com.ctcsalarycalculator.engine.Esi;
import com.ctcsalarycalculator.engine.Gratuity;
import com.ctcsalarycalculator.engine.Hra;
import com.ctcsalarycalculator.engine.ProfessionalTax;
import com.ctcsalarycalculator.engine.ProvidentFund;
import com.ctcsalarycalculator.engine.Rates;
import com.ctcsalarycalculator.engine.Regime;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/rules")
@Tag(name = "Tax rules", description = "The statutory figures the engine uses. No token needed.")
public class TaxRulesController {

  /** @param to the slab's upper bound, or null for the open-ended top slab */
  public record SlabRule(double from, Double to, double rate) {}

  public record RegimeRules(
      Map<String, List<SlabRule>> slabs,
      double standardDeduction,
      Rates.RebateRule rebate,
      List<Rates.SurchargeTier> surcharge) {}

  public record TaxRules(
      String taxYear,
      Map<String, RegimeRules> regimes,
      double cessRate,
      Map<String, Object> providentFund,
      Map<String, Object> esi,
      Map<String, Object> gratuity,
      Map<String, Object> deductionCaps,
      List<String> hraFiftyPercentCities,
      List<ProfessionalTax.StateInfo> states,
      List<String> cities) {}

  private static final TaxRules RULES = build();

  @GetMapping("/{taxYear}")
  @Operation(
      summary = "Tax rules for a tax year",
      description = "Slabs, rebates, surcharge, cess, PF, ESI, gratuity, deduction caps, and the"
          + " state and city codes the calculator accepts. Only 2026-27 is available.")
  public TaxRules rules(@PathVariable String taxYear) {
    if (!Rates.TAX_YEAR.equals(taxYear)) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "Only tax year " + Rates.TAX_YEAR + " is available.");
    }
    return RULES;
  }

  private static TaxRules build() {
    Map<String, RegimeRules> regimes = new LinkedHashMap<>();
    regimes.put(
        Regime.NEW.value(),
        regime(Regime.NEW, Map.of("everyone", slabs(Rates.NEW_REGIME_SLABS))));
    Map<String, List<SlabRule>> old = new LinkedHashMap<>();
    old.put("below60", slabs(Rates.OLD_REGIME_BELOW_60));
    old.put("senior", slabs(Rates.OLD_REGIME_SENIOR));
    old.put("superSenior", slabs(Rates.OLD_REGIME_SUPER_SENIOR));
    regimes.put(Regime.OLD.value(), regime(Regime.OLD, old));

    Map<String, Object> pf = new LinkedHashMap<>();
    pf.put("wageCeiling", ProvidentFund.WAGE_CEILING);
    pf.put("wageCeilingBefore17September2026", ProvidentFund.PREVIOUS_WAGE_CEILING);
    pf.put("ceilingByMonth", ProvidentFund.CEILING_BY_MONTH);
    pf.put("employeeRate", ProvidentFund.EMPLOYEE_RATE);
    pf.put("employerRate", ProvidentFund.EMPLOYER_RATE);
    pf.put("pensionRate", ProvidentFund.EPS_RATE);

    Map<String, Object> esi = new LinkedHashMap<>();
    esi.put("wageCeiling", Esi.WAGE_CEILING);
    esi.put("wageCeilingDisabled", Esi.WAGE_CEILING_DISABLED);
    esi.put("employeeRate", Esi.EMPLOYEE_RATE);
    esi.put("employerRate", Esi.EMPLOYER_RATE);

    Map<String, Object> gratuity = new LinkedHashMap<>();
    gratuity.put("daysPerYear", Gratuity.DAYS_PER_YEAR);
    gratuity.put("workingDaysPerMonth", Gratuity.WORKING_DAYS_PER_MONTH);
    gratuity.put("maximum", Gratuity.MAXIMUM);
    gratuity.put("eligibilityYearsPermanent", Gratuity.ELIGIBILITY_YEARS_PERMANENT);
    gratuity.put("eligibilityYearsFixedTerm", Gratuity.ELIGIBILITY_YEARS_FIXED_TERM);

    Map<String, Object> caps = new LinkedHashMap<>();
    caps.put("sec80C", Deductions.SEC_80C);
    caps.put("nps80CCD1B", Deductions.NPS_80CCD_1B);
    caps.put("healthInsuranceSelf", Deductions.HEALTH_INSURANCE_SELF);
    caps.put("healthInsuranceSelfSenior", Deductions.HEALTH_INSURANCE_SELF_SENIOR);
    caps.put("healthInsuranceParents", Deductions.HEALTH_INSURANCE_PARENTS);
    caps.put("selfOccupiedInterest", Deductions.SELF_OCCUPIED_INTEREST);
    caps.put(
        "employerContributionPerquisiteLimit", Deductions.EMPLOYER_CONTRIBUTION_PERQUISITE_LIMIT);

    return new TaxRules(
        Rates.TAX_YEAR,
        regimes,
        Rates.CESS_RATE,
        pf,
        esi,
        gratuity,
        caps,
        Hra.FIFTY_PERCENT_CITIES,
        ProfessionalTax.STATES,
        Cities.KNOWN);
  }

  private static RegimeRules regime(Regime regime, Map<String, List<SlabRule>> slabs) {
    return new RegimeRules(
        slabs, Rates.standardDeduction(regime), Rates.rebate(regime), Rates.surcharge(regime));
  }

  private static List<SlabRule> slabs(List<Rates.Slab> slabs) {
    double from = 0;
    var rules = new java.util.ArrayList<SlabRule>();
    for (Rates.Slab slab : slabs) {
      rules.add(
          new SlabRule(from, Double.isInfinite(slab.upTo()) ? null : slab.upTo(), slab.rate()));
      from = slab.upTo();
    }
    return List.copyOf(rules);
  }
}
