package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/**
 * How the PF contribution base is set.
 *
 * <ul>
 *   <li>CEILING: both shares on wages capped at the month's ceiling. Most employers do this.
 *   <li>ACTUAL: both shares on full wages; above the ceiling this is voluntary but common.
 *   <li>NONE: not a PF member.
 * </ul>
 */
public enum PfMode {
  CEILING("ceiling"),
  ACTUAL("actual"),
  NONE("none");

  private final String value;

  PfMode(String value) {
    this.value = value;
  }

  @JsonValue
  public String value() {
    return value;
  }

  @JsonCreator
  public static PfMode from(String value) {
    return Codes.parse(PfMode.class, value, PfMode::value);
  }
}
