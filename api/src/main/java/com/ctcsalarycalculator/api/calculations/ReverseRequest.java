package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.engine.ReverseSolver;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

/** The in-hand pay wanted each month, and where you will work and live. */
public record ReverseRequest(
    @Schema(description = "Fixed in-hand pay wanted each month", example = "100000")
        @NotNull
        @DecimalMin("1000")
        @DecimalMax("5000000")
        Double inHand,
    @Schema(example = "KA") @KnownState String stateCode,
    @Schema(example = "Bengaluru") @KnownCity String city,
    @PositiveOrZero @DecimalMax("10000000") Double monthlyRent,
    @Schema(description = "Variable pay as a percentage of CTC, paid separately")
        @PositiveOrZero
        @DecimalMax(value = "100", inclusive = false)
        Double variablePercent) {

  public ReverseSolver.Query toQuery() {
    return new ReverseSolver.Query(
        inHand,
        stateCode != null ? stateCode : "KA",
        city != null ? city : "Bengaluru",
        monthlyRent != null ? monthlyRent : 0,
        variablePercent != null ? variablePercent : 0);
  }
}
