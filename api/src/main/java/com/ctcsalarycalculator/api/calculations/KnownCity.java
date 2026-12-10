package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.engine.Cities;
import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A city the engine knows, spelt as the website spells it ("Bengaluru", not "Bangalore"), or
 * "Other". Rejecting unknown names matters: a misspelt metro would silently get the 40% HRA limit.
 */
@Target({ElementType.FIELD, ElementType.RECORD_COMPONENT, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = KnownCity.Validator.class)
public @interface KnownCity {
  String message() default
      "is not a known city; use one from GET /api/v1/rules/2026-27, or \"Other\"";

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};

  class Validator implements ConstraintValidator<KnownCity, String> {
    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
      return value == null || Cities.isKnown(value);
    }
  }
}
