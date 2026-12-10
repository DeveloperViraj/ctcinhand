package com.ctcsalarycalculator.engine;

/**
 * Employees' State Insurance, Code on Social Security 2020 Chapter IV. Since 21 November 2025 the
 * ceiling test and the contribution base both use Labour Code wages, not gross salary.
 */
public final class Esi {
  private Esi() {}

  /** Covered when monthly wages do not exceed this. */
  public static final double WAGE_CEILING = 21_000;
  /** Ceiling for persons with disabilities. */
  public static final double WAGE_CEILING_DISABLED = 25_000;
  public static final double EMPLOYEE_RATE = 0.0075;
  public static final double EMPLOYER_RATE = 0.0325;

  public record Result(boolean applicable, double ceiling, double employee, double employer) {}

  /** Steady-state ESI for a full year at a constant wage. */
  public static Result compute(double monthlyWages, boolean disabled) {
    double wages = Math.max(0, monthlyWages);
    double ceiling = disabled ? WAGE_CEILING_DISABLED : WAGE_CEILING;
    boolean applicable = wages > 0 && wages <= ceiling;
    return new Result(
        applicable,
        ceiling,
        applicable ? wages * EMPLOYEE_RATE : 0,
        applicable ? wages * EMPLOYER_RATE : 0);
  }
}
