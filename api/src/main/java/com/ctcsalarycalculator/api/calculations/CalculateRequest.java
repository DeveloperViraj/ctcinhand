package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.engine.CalculatorInput;
import com.ctcsalarycalculator.engine.ComponentValue;
import com.ctcsalarycalculator.engine.Deductions;
import com.ctcsalarycalculator.engine.EmployerType;
import com.ctcsalarycalculator.engine.EmploymentType;
import com.ctcsalarycalculator.engine.PfMode;
import com.ctcsalarycalculator.engine.PtCategory;
import com.fasterxml.jackson.annotation.JsonIgnore;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

/**
 * One offer to calculate. Only {@code ctc} is required: every other field defaults to the
 * website's Quick mode (Basic at 50% of CTC, HRA at 50% of Basic, PF on the capped wage, gratuity
 * and employer PF inside the CTC, Karnataka, Bengaluru, age 30).
 */
@Schema(description = "An offer to calculate. Only ctc is required; the rest default to Quick mode.")
public record CalculateRequest(
    @Schema(description = "Annual cost to company, in rupees", example = "1200000")
        @NotNull
        @Positive
        @DecimalMax("1000000000")
        Double ctc,
    @Schema(description = "One-time joining bonus included in the CTC") @PositiveOrZero
        Double joiningBonus,
    @Schema(description = "Basic + DA: percent of CTC, or rupees a year") @Valid
        ComponentRequest basic,
    @Schema(description = "HRA: percent of Basic, or rupees a year") @Valid ComponentRequest hra,
    @Schema(description = "Leave travel allowance: percent of Basic, or rupees a year") @Valid
        ComponentRequest lta,
    @Schema(description = "Variable pay: percent of CTC, or rupees a year") @Valid
        ComponentRequest variable,
    @Schema(description = "Employer NPS: percent of Basic, or rupees a year") @Valid
        ComponentRequest employerNps,
    @Schema(description = "Special allowance. Leave it out to absorb whatever CTC remains") @Valid
        ComponentRequest specialAllowance,
    @Schema(description = "PF on the capped wage, on the full wage, or not a member") PfMode pfMode,
    Boolean employerPfInCtc,
    Boolean employerEsiInCtc,
    Boolean gratuityInCtc,
    @Schema(description = "Treat special allowance as wages in full (statute's literal reading)")
        Boolean specialAllowanceAsWages,
    @Min(16) @Max(100) Integer age,
    Boolean resident,
    @Schema(description = "\"government\" means Central or State Government only") EmployerType employerType,
    EmploymentType employmentType,
    @Schema(description = "Years of service, for the gratuity estimate") @PositiveOrZero @Max(60)
        Double yearsOfService,
    @Schema(description = "Raises the ESI wage ceiling to Rs 25,000") Boolean disabled,
    @Schema(description = "Work state code", example = "KA") @KnownState String stateCode,
    @Schema(description = "City you live in, or \"Other\"", example = "Bengaluru") @KnownCity String city,
    @Schema(description = "Rent paid each month, for HRA") @PositiveOrZero @DecimalMax("10000000")
        Double monthlyRent,
    PtCategory ptCategory,
    @Schema(description = "Use this monthly professional tax instead of the calculated one")
        @PositiveOrZero
        @Max(2500)
        Double ptOverrideMonthly,
    @Valid DeductionsRequest deductions) {

  /** A component as a percentage of its base or as rupees a year. */
  public record ComponentRequest(
      @NotNull ComponentValue.Unit unit, @NotNull @PositiveOrZero Double value) {

    @JsonIgnore
    @Schema(hidden = true)
    @AssertTrue(message = "a percentage cannot be more than 100")
    public boolean isPercentWithinRange() {
      return unit != ComponentValue.Unit.PERCENT || value == null || value <= 100;
    }

    ComponentValue toValue() {
      return new ComponentValue(unit, value);
    }
  }

  /** Old-regime deductions, rupees a year. Caps are applied for you and reported in "notices". */
  public record DeductionsRequest(
      @Schema(description = "80C investments other than PF, which is added automatically")
          @PositiveOrZero
          Double sec80C,
      @PositiveOrZero Double nps80CCD1B,
      @Schema(description = "Health insurance premium for self and parents") @PositiveOrZero
          Double healthInsurance,
      @Schema(description = "Interest on a loan for a self-occupied house") @PositiveOrZero
          Double selfOccupiedInterest) {

    Deductions.Inputs toInputs() {
      return new Deductions.Inputs(
          orZero(sec80C), orZero(nps80CCD1B), orZero(healthInsurance), orZero(selfOccupiedInterest));
    }
  }

  public CalculatorInput toInput() {
    CalculatorInput.Builder b = CalculatorInput.DEFAULT.toBuilder().ctc(ctc);
    if (joiningBonus != null) b.joiningBonus(joiningBonus);
    if (basic != null) b.basic(basic.toValue());
    if (hra != null) b.hra(hra.toValue());
    if (lta != null) b.lta(lta.toValue());
    if (variable != null) b.variable(variable.toValue());
    if (employerNps != null) b.employerNps(employerNps.toValue());
    if (specialAllowance != null) b.specialAllowance(specialAllowance.toValue());
    if (pfMode != null) b.pfMode(pfMode);
    if (employerPfInCtc != null) b.employerPfInCtc(employerPfInCtc);
    if (employerEsiInCtc != null) b.employerEsiInCtc(employerEsiInCtc);
    if (gratuityInCtc != null) b.gratuityInCtc(gratuityInCtc);
    if (specialAllowanceAsWages != null) b.specialAllowanceAsWages(specialAllowanceAsWages);
    if (age != null) b.age(age);
    if (resident != null) b.resident(resident);
    if (employerType != null) b.employerType(employerType);
    if (employmentType != null) b.employmentType(employmentType);
    if (yearsOfService != null) b.yearsOfService(yearsOfService);
    if (disabled != null) b.disabled(disabled);
    if (stateCode != null) b.stateCode(stateCode);
    if (city != null) b.city(city);
    if (monthlyRent != null) b.monthlyRent(monthlyRent);
    if (ptCategory != null) b.ptCategory(ptCategory);
    if (ptOverrideMonthly != null) b.ptOverrideMonthly(ptOverrideMonthly);
    if (deductions != null) b.deductions(deductions.toInputs());
    return b.build();
  }

  private static double orZero(Double value) {
    return value == null ? 0 : value;
  }
}
