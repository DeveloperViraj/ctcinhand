package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** Maharashtra's professional tax schedule has separate entries for men and women. */
public enum PtCategory {
  MEN("men"),
  WOMEN("women");

  private final String value;

  PtCategory(String value) {
    this.value = value;
  }

  @JsonValue
  public String value() {
    return value;
  }

  @JsonCreator
  public static PtCategory from(String value) {
    return Codes.parse(PtCategory.class, value, PtCategory::value);
  }
}
