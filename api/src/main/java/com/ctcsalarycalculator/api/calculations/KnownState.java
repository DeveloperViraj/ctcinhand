package com.ctcsalarycalculator.api.calculations;

import com.ctcsalarycalculator.engine.ProfessionalTax;
import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** A two-letter state or union territory code the engine knows, such as KA or MH. Null is allowed. */
@Target({ElementType.FIELD, ElementType.RECORD_COMPONENT, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = KnownState.Validator.class)
public @interface KnownState {
  String message() default "is not a state code; see GET /api/v1/rules/2026-27 for the list";

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};

  class Validator implements ConstraintValidator<KnownState, String> {
    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
      return value == null || ProfessionalTax.isKnownState(value);
    }
  }
}
