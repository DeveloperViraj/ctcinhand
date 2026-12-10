package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** The two income-tax regimes: the default new regime (s.202) and the old one. */
public enum Regime {
  NEW("new"),
  OLD("old");

  private final String value;

  Regime(String value) {
    this.value = value;
  }

  @JsonValue
  public String value() {
    return value;
  }

  @JsonCreator
  public static Regime from(String value) {
    return Codes.parse(Regime.class, value, Regime::value);
  }
}
