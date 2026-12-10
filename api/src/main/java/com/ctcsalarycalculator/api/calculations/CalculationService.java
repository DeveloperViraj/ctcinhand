package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.api.web.ApiException;
import com.ctcsalarycalculator.engine.Calculator;
import com.ctcsalarycalculator.engine.CalculatorInput;
import com.ctcsalarycalculator.engine.ReverseSolver;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Runs the engine and turns its "cannot calculate this" answers into 422 responses. */
@Service
public class CalculationService {

  public Calculator.Result calculate(CalculatorInput input) {
    Calculator.Result result = Calculator.calculate(input);
    if (!result.errors().isEmpty()) {
      throw new ApiException(
          HttpStatus.UNPROCESSABLE_CONTENT,
          "This salary structure cannot be calculated as entered.",
          result.errors());
    }
    return result;
  }

  public ReverseSolver.Outcome ctcForInHand(ReverseSolver.Query query) {
    return ReverseSolver.ctcForInHand(query)
        .orElseThrow(
            () ->
                new ApiException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "No CTC on the standard structure gives that in-hand pay."));
  }
}
