package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.api.config.OpenApiConfig;
import com.ctcsalarycalculator.engine.Calculator;
import com.ctcsalarycalculator.engine.ReverseSolver;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Calculator", description = "CTC to in-hand, and in-hand back to CTC")
@SecurityRequirement(name = OpenApiConfig.BEARER)
public class CalculationController {
  private final CalculationService calculations;

  public CalculationController(CalculationService calculations) {
    this.calculations = calculations;
  }

  @PostMapping("/calculate")
  @Operation(
      summary = "CTC to in-hand salary, under both tax regimes",
      description =
          "The full breakdown the website shows: salary structure, Labour Code wages, PF, ESI,"
              + " professional tax month by month, gratuity, and each regime's deductions, tax"
              + " and take-home. 'better' names the cheaper regime. 422 if the structure does not"
              + " add up, with the reasons in 'errors'.")
  public Calculator.Result calculate(@Valid @RequestBody CalculateRequest request) {
    return calculations.calculate(request.toInput());
  }

  @PostMapping("/reverse")
  @Operation(
      summary = "In-hand salary to CTC",
      description =
          "The smallest CTC, rounded up to Rs 1,000, whose monthly in-hand pay reaches the"
              + " target on the standard structure, taking the cheaper regime.")
  public ReverseSolver.Outcome reverse(@Valid @RequestBody ReverseRequest request) {
    return calculations.ctcForInHand(request.toQuery());
  }
}
