package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** A salary component given either as a percentage of some base or as rupees a year. */
public record ComponentValue(Unit unit, double value) {

  public enum Unit {
    PERCENT("percent"),
    RUPEES("rupees");

    private final String code;

    Unit(String code) {
      this.code = code;
    }

    @JsonValue
    public String code() {
      return code;
    }

    @JsonCreator
    public static Unit from(String code) {
      return Codes.parse(Unit.class, code, Unit::code);
    }
  }

  public static ComponentValue percent(double value) {
    return new ComponentValue(Unit.PERCENT, value);
  }

  public static ComponentValue rupees(double value) {
    return new ComponentValue(Unit.RUPEES, value);
  }

  /** Rupees a year, given the base a percentage is taken of. */
  public double resolve(double base) {
    return unit == Unit.PERCENT ? (base * value) / 100 : value;
  }
}
