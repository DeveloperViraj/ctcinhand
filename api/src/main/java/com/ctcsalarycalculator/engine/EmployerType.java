package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** GOVERNMENT means Central or State Government only; PSUs count as OTHER. */
public enum EmployerType {
  GOVERNMENT("government"),
  OTHER("other");

  private final String value;

  EmployerType(String value) {
    this.value = value;
  }

  @JsonValue
  public String value() {
    return value;
  }

  @JsonCreator
  public static EmployerType from(String value) {
    return Codes.parse(EmployerType.class, value, EmployerType::value);
  }
}
