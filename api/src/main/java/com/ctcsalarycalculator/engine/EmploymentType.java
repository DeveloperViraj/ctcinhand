package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** Fixed-term employees engaged directly qualify for gratuity after one year, pro rata. */
public enum EmploymentType {
  PERMANENT("permanent"),
  FIXED_TERM("fixed-term");

  private final String value;

  EmploymentType(String value) {
    this.value = value;
  }

  @JsonValue
  public String value() {
    return value;
  }

  @JsonCreator
  public static EmploymentType from(String value) {
    return Codes.parse(EmploymentType.class, value, EmploymentType::value);
  }
}
