package com.ctcsalarycalculator.engine;

import com.fasterxml.jackson.annotation.JsonValue;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.DoubleUnaryOperator;
import java.util.function.ToDoubleFunction;

/**
 * Professional tax (tax on employment, Constitution Art. 276(2), at most Rs 2,500 a year), computed
 * month by month, April to March, because schedules are not uniform across the year: Maharashtra
 * and Karnataka charge more in February, West Bengal changes its table on 1 October 2026, Bihar
 * takes the whole year's tax from September's salary, Jharkhand collects quarterly, and Kerala and
 * Chennai half-yearly. Only verified schedules are calculated; other levying states are reported as
 * unverified rather than guessed. A port of src/lib/tax/professional-tax.ts, which cites the Act or
 * notification behind every schedule.
 */
public final class ProfessionalTax {
  private ProfessionalTax() {}

  public static final List<String> FY_MONTHS =
      List.of("Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar");

  private static final int JUNE = 2;
  private static final int SEPTEMBER = 5;
  private static final int OCTOBER = 6;
  private static final int DECEMBER = 8;
  private static final int FEBRUARY = 10;
  private static final int MARCH = 11;

  public enum Status {
    CALCULATED("calculated"),
    EXEMPT("exempt"),
    NOT_LEVIED("not-levied"),
    UNVERIFIED("unverified");

    private final String value;

    Status(String value) {
      this.value = value;
    }

    @JsonValue
    public String value() {
      return value;
    }
  }

  /** Whether a state's schedule has been verified, as listed in {@link #STATES}. */
  public enum Levy {
    VERIFIED("verified"),
    NOT_LEVIED("not-levied"),
    UNVERIFIED("unverified");

    private final String value;

    Levy(String value) {
      this.value = value;
    }

    @JsonValue
    public String value() {
      return value;
    }
  }

  /**
   * @param monthlyGross regular monthly gross: basic, DA, allowances, without bonus or gratuity
   * @param annualBonus annual bonus or variable pay; Karnataka counts it as salary
   * @param liableToIncomeTax Punjab's levy applies only to income-tax payers
   * @param city used only where a local body sets the tax (Chennai)
   */
  public record Input(
      double monthlyGross,
      double annualBonus,
      int age,
      PtCategory category,
      boolean liableToIncomeTax,
      String city) {}

  /**
   * @param monthly twelve amounts, April to March; all zero unless the status is CALCULATED
   * @param label what the levy is called where it is not named "professional tax"
   * @param caveat shown when the figure rests on sources that could not be confirmed, or null
   */
  public record Result(
      Status status,
      List<Double> monthly,
      double annual,
      String label,
      String note,
      String caveat) {}

  /** @param note replaces the standard explanation where a state needs its own, or null */
  public record StateInfo(String code, String name, Levy pt, String note) {}

  @FunctionalInterface
  private interface MonthlyRule {
    double apply(double salary, int month, Input input);
  }

  private record Schedule(
      ToDoubleFunction<Input> salaryBasis,
      MonthlyRule monthly,
      Integer exemptAge,
      String label,
      String source,
      String caveat) {}

  private static double febRate(double normal, double february, int month) {
    return month == FEBRUARY ? february : normal;
  }

  /**
   * For a fixed yearly amount deducted in instalments: the instalments land in the given months,
   * and any remainder that does not divide evenly goes into the last one.
   */
  private static double spread(double annual, int[] months, int month) {
    int i = -1;
    for (int k = 0; k < months.length; k++) {
      if (months[k] == month) {
        i = k;
        break;
      }
    }
    if (i == -1) {
      return 0;
    }
    double each = Math.floor(annual / months.length);
    return i == months.length - 1 ? annual - each * (months.length - 1) : each;
  }

  /** Half-yearly schedules charge each half-year's tax once in that half: September and March. */
  private static double halfYearly(DoubleUnaryOperator charge, double halfYear, int month) {
    return spread(charge.applyAsDouble(halfYear), new int[] {SEPTEMBER}, month)
        + spread(charge.applyAsDouble(halfYear), new int[] {MARCH}, month);
  }

  /** The amount of the first band whose upper bound the salary does not exceed. */
  private static DoubleUnaryOperator band(double... upToThenAmount) {
    return salary -> {
      for (int k = 0; k < upToThenAmount.length; k += 2) {
        if (salary <= upToThenAmount[k]) {
          return upToThenAmount[k + 1];
        }
      }
      return 0;
    };
  }

  private static final double INF = Double.POSITIVE_INFINITY;
  private static final int[] EVERY_MONTH = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11};

  private static final DoubleUnaryOperator TS_AP_BANDS = band(15_000, 0, 20_000, 150, INF, 200);
  private static final DoubleUnaryOperator WB_BEFORE_OCTOBER =
      band(10_000, 0, 15_000, 110, 25_000, 130, 40_000, 150, INF, 200);
  private static final DoubleUnaryOperator WB_FROM_OCTOBER =
      band(20_000, 0, 30_000, 100, 50_000, 140, 1_00_000, 170, INF, 208);

  private static final Map<String, Schedule> SCHEDULES = new LinkedHashMap<>();
  private static final Map<String, Map<String, Schedule>> LOCAL_SCHEDULES = new LinkedHashMap<>();

  static {
    SCHEDULES.put(
        "MH",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> {
              if (input.category() == PtCategory.WOMEN) {
                return salary > 25_000 ? febRate(200, 300, m) : 0;
              }
              if (salary <= 7_500) {
                return 0;
              }
              if (salary <= 10_000) {
                return 175; // No February adjustment in this band.
              }
              return febRate(200, 300, m);
            },
            65,
            null,
            "Maharashtra PT Act 1975, Schedule I Entry 1 (amended 2023)",
            null));
    SCHEDULES.put(
        "KA",
        new Schedule(
            i -> i.monthlyGross() + i.annualBonus() / 12,
            (salary, m, input) -> salary >= 25_000 ? febRate(200, 300, m) : 0,
            60,
            null,
            "Karnataka PT Act 1976, Schedule Sl. 1 (amended 2023 and 2025)",
            null));
    SCHEDULES.put(
        "TS",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> TS_AP_BANDS.applyAsDouble(salary),
            null,
            null,
            "Telangana PT Act 1987, First Schedule",
            null));
    SCHEDULES.put(
        "AP",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> TS_AP_BANDS.applyAsDouble(salary),
            null,
            null,
            "Andhra Pradesh PT Act 1987, First Schedule",
            "Andhra Pradesh publishes the same table as Telangana, but we could not load the state"
                + " portal to confirm it directly."));
    SCHEDULES.put(
        "WB",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) ->
                m < OCTOBER
                    ? WB_BEFORE_OCTOBER.applyAsDouble(salary)
                    : WB_FROM_OCTOBER.applyAsDouble(salary),
            null,
            null,
            "West Bengal PT Act 1979, Schedule substituted by Notification 1407-F.T. (from 1"
                + " October 2026)",
            "West Bengal replaced its professional tax slabs from 1 October 2026, so"
                + " April-September and October-March are charged differently. The new table is"
                + " from Notification 1407-F.T. (Kolkata Gazette, 18 August 2026), published as a"
                + " draft for objections; we have not found the final version, so if it changed,"
                + " the October-March figures may differ."));
    SCHEDULES.put(
        "PB",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> input.liableToIncomeTax() ? 200 : 0,
            null,
            "Punjab State Development Tax",
            "Punjab State Development Tax Act 2018 (Punjab Act 11 of 2018)",
            "Punjab charges this only to employees liable to income tax. We apply it above the"
                + " basic exemption limit; the state has not published a readable clarification of"
                + " the threshold under the Income-tax Act, 2025."));
    SCHEDULES.put(
        "GJ",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> salary > 12_000 ? 200 : 0,
            null,
            null,
            "Gujarat PT Act 1976, Schedule Entry 1 (rates from 1 April 2022)",
            null));
    SCHEDULES.put(
        "MP",
        new Schedule(
            i -> i.monthlyGross() * 12,
            (annual, m, input) -> {
              if (annual <= 2_25_000) {
                return 0;
              }
              if (annual <= 3_00_000) {
                return 125;
              }
              if (annual <= 4_00_000) {
                return m == MARCH ? 174 : 166;
              }
              return m == MARCH ? 212 : 208;
            },
            null,
            null,
            "Madhya Pradesh Vritti Kar Adhiniyam 1995, Schedule Entry 1",
            "Madhya Pradesh sets its slabs on annual salary. We use your regular salary for the"
                + " year, without variable pay."));
    SCHEDULES.put(
        "AS",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> {
              // People above 60 are exempt if gross income is at most Rs 5 lakh.
              if (input.age() >= 60 && input.monthlyGross() * 12 + input.annualBonus() <= 5_00_000) {
                return 0;
              }
              if (salary <= 15_000) {
                return 0;
              }
              if (salary < 25_000) {
                return 180;
              }
              return 208;
            },
            null,
            null,
            "Assam PT Act 1947, Schedule Entry 1 (revised 1 April 2025)",
            null));
    DoubleUnaryOperator bihar = band(3_00_000, 0, 5_00_000, 1_000, 10_00_000, 2_000, INF, 2_500);
    SCHEDULES.put(
        "BR",
        new Schedule(
            i -> i.monthlyGross() * 12,
            (annual, m, input) -> spread(bihar.applyAsDouble(annual), new int[] {SEPTEMBER}, m),
            null,
            null,
            "Bihar Professions Tax Act 2011, Schedule; deducted from September salary (rule 5)",
            "Bihar's Act tests your income for the year. We use your regular salary; other income"
                + " or a large bonus could move you to a higher slab."));
    DoubleUnaryOperator jharkhand =
        band(3_00_000, 0, 5_00_000, 1_200, 8_00_000, 1_800, 10_00_000, 2_100, INF, 2_500);
    SCHEDULES.put(
        "JH",
        new Schedule(
            i -> i.monthlyGross() * 12,
            (annual, m, input) ->
                spread(
                    jharkhand.applyAsDouble(annual),
                    new int[] {JUNE, SEPTEMBER, DECEMBER, MARCH},
                    m),
            null,
            null,
            "Jharkhand Professions Tax Act 2011, Schedule Entry 1; deducted quarterly (rule 15)",
            "Jharkhand's rules require the tax to be deducted every quarter but let employers"
                + " choose the month, so we show each quarter's share at the end of the quarter."));
    DoubleUnaryOperator kerala =
        band(
            11_999, 0, 17_999, 320, 29_999, 450, 44_999, 600, 99_999, 750, 1_24_999, 1_000, INF,
            1_250);
    SCHEDULES.put(
        "KL",
        new Schedule(
            i -> i.monthlyGross() * 6,
            (halfYear, m, input) -> halfYearly(kerala, halfYear, m),
            null,
            null,
            "Kerala Municipality and Panchayat Raj Acts, rates revised by G.O. 1149/2024/LSGD",
            "Kerala charges professional tax for each half-year. Employers choose the month they"
                + " deduct it in, so we show each half-year's tax in September and March."));
    DoubleUnaryOperator tripura = band(7_500, 0, 15_000, 150, INF, 208);
    SCHEDULES.put(
        "TR",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> tripura.applyAsDouble(salary),
            null,
            null,
            "Tripura PT Act 1997, Schedule Sl. 1 (revised July 2018)",
            null));
    DoubleUnaryOperator sikkim = band(20_000, 0, 30_000, 125, 40_000, 150, INF, 200);
    SCHEDULES.put(
        "SK",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> sikkim.applyAsDouble(salary),
            null,
            null,
            "Sikkim Tax on Professions Act 2006, Schedule Entry 1",
            "We confirmed Sikkim's slabs in the 2006 Act and found no later amendment, but could"
                + " not reach the state's own rate page to check it is still current."));
    DoubleUnaryOperator manipur =
        band(50_000, 0, 75_000, 1_200, 1_00_000, 2_000, 1_25_000, 2_400, INF, 2_500);
    SCHEDULES.put(
        "MN",
        new Schedule(
            i -> i.monthlyGross() * 12,
            (annual, m, input) -> spread(manipur.applyAsDouble(annual), EVERY_MONTH, m),
            null,
            null,
            "Manipur PT Act 1981, Schedule Entry A (Eighth Amendment Act 2012)",
            "Manipur sets an annual amount and its Act does not fix the instalments, so we spread"
                + " it evenly over the year with the remainder in March."));
    DoubleUnaryOperator mizoram =
        band(
            5_000, 0, 8_000, 75, 10_000, 120, 12_000, 150, 15_000, 180, 20_000, 195, INF, 208);
    SCHEDULES.put(
        "MZ",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> mizoram.applyAsDouble(salary),
            null,
            null,
            "Mizoram PT Act 1995, Schedule Sl. 1 (notification of 11 July 2024)",
            null));
    SCHEDULES.put(
        "NL",
        new Schedule(
            Input::monthlyGross,
            (salary, m, input) -> {
              if (salary < 4_000) {
                return 0;
              }
              if (salary < 5_000) {
                return 35;
              }
              if (salary < 7_000) {
                return 75;
              }
              if (salary < 9_000) {
                return 110;
              }
              if (salary < 12_000) {
                return 180;
              }
              return 208;
            },
            null,
            null,
            "Nagaland PT Act 1968, Schedule Sl. 1 (Taxes Department schedule)",
            "Nagaland's published schedule is undated. We found no later revision, but check your"
                + " payslip."));
    DoubleUnaryOperator puducherry =
        band(
            99_999, 0, 2_00_000, 250, 3_00_000, 500, 4_00_000, 750, 5_00_000, 1_000, INF, 1_250);
    SCHEDULES.put(
        "PY",
        new Schedule(
            i -> i.monthlyGross() * 6,
            (halfYear, m, input) -> halfYearly(puducherry, halfYear, m),
            null,
            null,
            "Puducherry Municipalities and Panchayats Acts (amended 2017), G.O.Ms.No.24/F3/2017",
            "These are the minimum half-yearly rates set by Puducherry's 2017 amendments; a local"
                + " body may charge more. Government employees have the tax recovered quarterly; we"
                + " show each half-year's tax in September and March."));

    DoubleUnaryOperator chennai =
        band(21_000, 0, 30_000, 180, 45_000, 425, 60_000, 930, 75_000, 1_025, INF, 1_250);
    LOCAL_SCHEDULES.put(
        "TN",
        Map.of(
            "Chennai",
            new Schedule(
                i -> i.monthlyGross() * 6,
                (halfYear, m, input) -> halfYearly(chennai, halfYear, m),
                null,
                null,
                "Greater Chennai Corporation, Tamil Nadu Urban Local Bodies Act 1998 s.117-B",
                "Chennai charges professional tax for each half-year, and employers choose the"
                    + " month they deduct it in, so we show each half-year's tax in September and"
                    + " March. Other Tamil Nadu towns set their own rates.")));
  }

  /** Every state and union territory. */
  public static final List<StateInfo> STATES =
      List.of(
          new StateInfo("AN", "Andaman & Nicobar Islands", Levy.NOT_LEVIED, null),
          new StateInfo("AP", "Andhra Pradesh", Levy.VERIFIED, null),
          new StateInfo("AR", "Arunachal Pradesh", Levy.NOT_LEVIED, null),
          new StateInfo("AS", "Assam", Levy.VERIFIED, null),
          new StateInfo("BR", "Bihar", Levy.VERIFIED, null),
          new StateInfo("CH", "Chandigarh", Levy.NOT_LEVIED, null),
          new StateInfo("CT", "Chhattisgarh", Levy.NOT_LEVIED, null),
          new StateInfo("DH", "Dadra & Nagar Haveli and Daman & Diu", Levy.NOT_LEVIED, null),
          new StateInfo("DL", "Delhi", Levy.NOT_LEVIED, null),
          new StateInfo("GA", "Goa", Levy.NOT_LEVIED, null),
          new StateInfo("GJ", "Gujarat", Levy.VERIFIED, null),
          new StateInfo("HR", "Haryana", Levy.NOT_LEVIED, null),
          new StateInfo("HP", "Himachal Pradesh", Levy.NOT_LEVIED, null),
          new StateInfo("JK", "Jammu & Kashmir", Levy.NOT_LEVIED, null),
          new StateInfo("JH", "Jharkhand", Levy.VERIFIED, null),
          new StateInfo("KA", "Karnataka", Levy.VERIFIED, null),
          new StateInfo("KL", "Kerala", Levy.VERIFIED, null),
          new StateInfo("LA", "Ladakh", Levy.NOT_LEVIED, null),
          new StateInfo("LD", "Lakshadweep", Levy.NOT_LEVIED, null),
          new StateInfo("MP", "Madhya Pradesh", Levy.VERIFIED, null),
          new StateInfo("MH", "Maharashtra", Levy.VERIFIED, null),
          new StateInfo("MN", "Manipur", Levy.VERIFIED, null),
          new StateInfo(
              "ML",
              "Meghalaya",
              Levy.UNVERIFIED,
              "Meghalaya moved its professional tax rates out of its Act in 2022 and now sets them"
                  + " by notification, which we could not find on an official site. Take-home is"
                  + " shown before professional tax; enter the amount from your payslip for an"
                  + " exact figure (it can never exceed Rs 2,500 a year)."),
          new StateInfo("MZ", "Mizoram", Levy.VERIFIED, null),
          new StateInfo("NL", "Nagaland", Levy.VERIFIED, null),
          new StateInfo(
              "OR",
              "Odisha",
              Levy.NOT_LEVIED,
              "Odisha abolished professional tax from 1 April 2026: the Repeal Ordinance, 2026"
                  + " (Odisha Gazette, 21 April 2026) repealed its Professions Tax Act, so nothing"
                  + " is deducted this year."),
          new StateInfo("PY", "Puducherry", Levy.VERIFIED, null),
          new StateInfo("PB", "Punjab", Levy.VERIFIED, null),
          new StateInfo("RJ", "Rajasthan", Levy.NOT_LEVIED, null),
          new StateInfo("SK", "Sikkim", Levy.VERIFIED, null),
          new StateInfo(
              "TN",
              "Tamil Nadu",
              Levy.UNVERIFIED,
              "In Tamil Nadu each town sets its own professional tax. We calculate Greater Chennai"
                  + " Corporation rates when you choose Chennai as your city; elsewhere, take-home"
                  + " is shown before it, so enter the amount from your payslip for an exact"
                  + " figure."),
          new StateInfo("TS", "Telangana", Levy.VERIFIED, null),
          new StateInfo("TR", "Tripura", Levy.VERIFIED, null),
          new StateInfo("UP", "Uttar Pradesh", Levy.NOT_LEVIED, null),
          new StateInfo("UK", "Uttarakhand", Levy.NOT_LEVIED, null),
          new StateInfo("WB", "West Bengal", Levy.VERIFIED, null));

  private static final Map<String, StateInfo> BY_CODE = byCode();

  private static Map<String, StateInfo> byCode() {
    Map<String, StateInfo> map = new LinkedHashMap<>();
    STATES.forEach(state -> map.put(state.code(), state));
    return Collections.unmodifiableMap(map);
  }

  public static boolean isKnownState(String code) {
    return BY_CODE.containsKey(code);
  }

  private static List<Double> zeros() {
    return Collections.nCopies(12, 0.0);
  }

  public static Result compute(String stateCode, Input input) {
    StateInfo state = BY_CODE.get(stateCode);
    Schedule schedule = SCHEDULES.get(stateCode);
    if (schedule == null && input.city() != null) {
      schedule = LOCAL_SCHEDULES.getOrDefault(stateCode, Map.of()).get(input.city());
    }
    String label =
        schedule != null && schedule.label() != null ? schedule.label() : "Professional tax";

    // Checked before the schedule lookup: states that levy nothing deliberately have no schedule.
    if (state != null && state.pt() == Levy.NOT_LEVIED) {
      return new Result(
          Status.NOT_LEVIED,
          zeros(),
          0,
          label,
          state.note() != null
              ? state.note()
              : state.name() + " does not levy professional tax on salaried employees.",
          // A state that stopped levying recently (Odisha) explains itself.
          state.note());
    }
    if (state == null || schedule == null) {
      String note =
          state != null && state.note() != null
              ? state.note()
              : (state != null ? state.name() : "This state")
                  + " levies professional tax, but we have not verified its slabs, so take-home is"
                  + " shown before it. Enter the amount from your payslip for an exact figure (it"
                  + " can never exceed Rs 2,500 a year).";
      return new Result(Status.UNVERIFIED, zeros(), 0, label, note, null);
    }
    if (schedule.exemptAge() != null && input.age() >= schedule.exemptAge()) {
      return new Result(
          Status.EXEMPT,
          zeros(),
          0,
          label,
          "People aged "
              + schedule.exemptAge()
              + " or over are exempt from professional tax in "
              + state.name()
              + ".",
          null);
    }

    double salary = schedule.salaryBasis().applyAsDouble(input);
    List<Double> monthly = new ArrayList<>(12);
    for (int m = 0; m < 12; m++) {
      monthly.add(schedule.monthly().apply(salary, m, input));
    }
    double annual = 0;
    for (double amount : monthly) {
      annual = annual + amount;
    }
    return new Result(
        Status.CALCULATED,
        Collections.unmodifiableList(monthly),
        annual,
        label,
        annual == 0
            ? "Your salary is below the "
                + state.name()
                + " "
                + label.toLowerCase(Locale.ROOT)
                + " threshold."
            : schedule.source(),
        schedule.caveat());
  }
}
