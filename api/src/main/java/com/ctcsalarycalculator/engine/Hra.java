package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.List;

/**
 * House Rent Allowance exemption, Income-tax Act 2025 Schedule III Sl. 11 with Rule 279: the least
 * of HRA received, rent paid minus a tenth of salary, and 50% of salary in the eight listed cities
 * (40% elsewhere). Salary means basic + DA. Old regime only.
 */
public final class Hra {
  private Hra() {}

  /** Rule 279(1): eight cities from FY 2026-27, not the old four metros. */
  public static final List<String> FIFTY_PERCENT_CITIES =
      List.of(
          "Ahmedabad", "Bengaluru", "Chennai", "Delhi", "Hyderabad", "Kolkata", "Mumbai", "Pune");

  /** Annual rent above this needs the landlord's PAN in the declaration to the employer. */
  public static final double LANDLORD_PAN_THRESHOLD = 1_00_000;

  public enum Binding {
    RECEIVED("received"),
    RENT("rent"),
    PERCENT("percent");

    private final String value;

    Binding(String value) {
      this.value = value;
    }

    @JsonValue
    public String value() {
      return value;
    }
  }

  public record Limbs(double received, double rentOverTenPercent, double percentOfSalary) {}

  /** @param binding which limb was the binding one */
  public record Result(
      double exemption, double rate, Limbs limbs, Binding binding, boolean needsLandlordPan) {}

  public static boolean isFiftyPercentCity(String city) {
    return FIFTY_PERCENT_CITIES.contains(city);
  }

  /** All amounts are annual. Salary means basic + DA for the same period. */
  public static Result exemption(
      double hraReceived, double annualRentPaid, double annualSalary, String city) {
    double received = Math.max(0, hraReceived);
    double rent = Math.max(0, annualRentPaid);
    double salary = Math.max(0, annualSalary);
    double rate = isFiftyPercentCity(city) ? 0.5 : 0.4;

    Limbs limbs = new Limbs(received, Math.max(0, rent - 0.1 * salary), rate * salary);
    double exemption =
        Math.min(limbs.received(), Math.min(limbs.rentOverTenPercent(), limbs.percentOfSalary()));
    Binding binding =
        exemption == limbs.received()
            ? Binding.RECEIVED
            : exemption == limbs.rentOverTenPercent() ? Binding.RENT : Binding.PERCENT;

    return new Result(exemption, rate, limbs, binding, rent > LANDLORD_PAN_THRESHOLD);
  }
}
