package com.ctcsalarycalculator.engine;

import java.util.Optional;

/**
 * In-hand to CTC: the smallest CTC whose fixed monthly in-hand pay reaches a target, on the Quick
 * structure for the chosen state, city and rent, taking the cheaper regime. A port of
 * src/lib/reverse.ts.
 *
 * <p>In-hand pay rises with CTC everywhere except just above Rs 12 lakh of taxable income, where the
 * new regime's rebate tapers off (marginal relief) and in-hand dips slightly. So the search bisects
 * first, then looks a little below the answer for a smaller CTC that also reaches the target.
 */
public final class ReverseSolver {
  private ReverseSolver() {}

  /** Above this the calculator is not a sensible guide (10 crore a year). */
  public static final long MAX_CTC = 10_00_00_000L;

  /** How far below the first answer to look for the marginal-relief dip, and in what steps. */
  private static final long DIP_WINDOW = 2_00_000;

  private static final long DIP_STEP = 1_000;

  /**
   * @param inHand the fixed in-hand pay wanted each month
   * @param variablePercent variable pay as a percentage of CTC, left out of monthly in-hand
   */
  public record Query(
      double inHand, String stateCode, String city, double monthlyRent, double variablePercent) {}

  /**
   * @param ctc the CTC to ask for: the smallest that reaches the target, rounded up to Rs 1,000
   * @param inReliefBand true when the answer sits where a little more CTC adds almost nothing
   */
  public record Outcome(
      long ctc,
      double variable,
      double monthly,
      double annual,
      double tax,
      Regime regime,
      boolean inReliefBand) {}

  public static CalculatorInput inputFor(long ctc, Query q) {
    return CalculatorInput.DEFAULT.toBuilder()
        .ctc(ctc)
        .stateCode(q.stateCode())
        .city(q.city())
        .monthlyRent(q.monthlyRent())
        .variable(ComponentValue.percent(q.variablePercent()))
        .build();
  }

  public static Optional<Outcome> ctcForInHand(Query q) {
    return new Search(q).run();
  }

  private static final class Search {
    private final Query query;

    Search(Query query) {
      this.query = query;
    }

    private Calculator.Result at(long ctc) {
      Calculator.Result result = Calculator.calculate(inputFor(ctc, query));
      return result.errors().isEmpty() ? result : null;
    }

    private boolean reaches(long ctc) {
      Calculator.Result result = at(ctc);
      return result != null
          && result.regimes().get(result.better()).monthlyTakeHome() >= query.inHand();
    }

    /** {@code high} reaches the target and {@code low} does not; narrow to the rupee. */
    private long smallest(long low, long high) {
      while (high - low > 1) {
        long mid = (low + high) / 2;
        if (reaches(mid)) {
          high = mid;
        } else {
          low = mid;
        }
      }
      return high;
    }

    Optional<Outcome> run() {
      double target = query.inHand();
      if (target <= 0) {
        return Optional.empty();
      }
      // In-hand pay can never exceed the CTC, so a year of the target is a safe lower bound.
      long floor = (long) Math.ceil(target * 12);
      if (floor > MAX_CTC) {
        return Optional.empty();
      }
      if (reaches(floor)) {
        return outcome(floor);
      }
      long lo = floor;
      long hi = floor * 2;
      while (!reaches(hi)) {
        lo = hi;
        hi *= 2;
        if (hi > MAX_CTC * 2) {
          return Optional.empty();
        }
      }
      long ctc = smallest(lo, hi);
      for (long c = Math.max(floor, ctc - DIP_WINDOW); c < ctc; c += DIP_STEP) {
        if (reaches(c)) {
          ctc = smallest(Math.max(floor, c - DIP_STEP), c);
          break;
        }
      }
      return outcome(ctc);
    }

    private Optional<Outcome> outcome(long exact) {
      // Round up, so the CTC to ask for always reaches the target. Inside the marginal-relief dip
      // a round number above can fall short again, so step up until it reaches.
      long ask = (long) Math.ceil(exact / 1_000.0) * 1_000;
      while (!reaches(ask) && ask <= MAX_CTC) {
        ask += 1_000;
      }
      Calculator.Result result = at(ask);
      if (result == null) {
        return Optional.empty();
      }
      Calculator.RegimeBreakdown best = result.regimes().get(result.better());
      return Optional.of(
          new Outcome(
              ask,
              result.structure().annual().variable(),
              best.monthlyTakeHome(),
              best.annualTakeHome(),
              best.tax().totalTax(),
              result.better(),
              result.better() == Regime.NEW
                  && result.regimes().newRegime().tax().rebateIsMarginalRelief()));
    }
  }
}
