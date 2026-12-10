package com.ctcsalarycalculator.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.util.Optional;
import org.junit.jupiter.api.Test;

class CalculatorTest {

  @Test
  void twelveLakhInBengaluruPaysNoTaxUnderTheNewRegime() {
    Calculator.Result r = Calculator.calculate(CalculatorInput.DEFAULT);
    assertThat(r.errors()).isEmpty();
    assertThat(r.better()).isEqualTo(Regime.NEW);
    assertThat(r.regimes().newRegime().tax().totalTax()).isZero();
    // Basic is half of CTC, so wages are basic and PF is capped at the month's ceiling.
    assertThat(r.structure().annual().basic()).isEqualTo(6_00_000);
    assertThat(r.structure().wages().wages()).isEqualTo(50_000);
    // Karnataka: Rs 200 a month, Rs 300 in February.
    assertThat(r.professionalTax().annual()).isEqualTo(2_500);
    assertThat(r.professionalTax().monthly().get(10)).isEqualTo(300);
  }

  @Test
  void componentsThatExceedTheCtcAreReportedNotHidden() {
    CalculatorInput input =
        CalculatorInput.DEFAULT.toBuilder()
            .basic(ComponentValue.percent(80))
            .hra(ComponentValue.percent(50))
            .build();
    assertThat(Calculator.calculate(input).errors())
        .singleElement()
        .asString()
        .startsWith("The components you entered add up to more than your CTC");
  }

  @Test
  void aJoiningBonusIsTakenOutBeforeAnythingIsCalculated() {
    Calculator.Result withBonus =
        Calculator.calculate(
            CalculatorInput.DEFAULT.toBuilder().ctc(13_00_000).joiningBonus(1_00_000).build());
    Calculator.Result without = Calculator.calculate(CalculatorInput.DEFAULT);
    assertThat(withBonus.regimes().newRegime().monthlyTakeHome())
        .isCloseTo(without.regimes().newRegime().monthlyTakeHome(), within(1e-9));
  }

  @Test
  void formatsRupeesInIndianDigitGrouping() {
    assertThat(Calculator.formatShort(999)).isEqualTo("Rs 999");
    assertThat(Calculator.formatShort(1_234)).isEqualTo("Rs 1,234");
    assertThat(Calculator.formatShort(12_34_567.4)).isEqualTo("Rs 12,34,567");
    assertThat(Calculator.formatShort(1_00_00_000)).isEqualTo("Rs 1,00,00,000");
    assertThat(Calculator.formatShort(7_50_000)).isEqualTo("Rs 7,50,000");
  }

  @Test
  void inHandToCtcMatchesTheWebsitesWorkedExamples() {
    // The figures on ctcsalarycalculator.com/in-hand-to-ctc-calculator for Karnataka.
    assertThat(ctcFor(30_000)).hasValueSatisfying(o -> assertThat(o.ctc()).isEqualTo(4_30_000));
    assertThat(ctcFor(1_00_000))
        .hasValueSatisfying(o -> assertThat(o.ctc()).isEqualTo(12_93_000));
  }

  @Test
  void inHandToCtcReachesTheTargetAtTheRoundedFigure() {
    Optional<ReverseSolver.Outcome> outcome = ctcFor(75_000);
    assertThat(outcome).isPresent();
    assertThat(outcome.get().monthly()).isGreaterThanOrEqualTo(75_000);
    assertThat(outcome.get().ctc() % 1_000).isZero();
  }

  private static Optional<ReverseSolver.Outcome> ctcFor(double inHand) {
    return ReverseSolver.ctcForInHand(new ReverseSolver.Query(inHand, "KA", "Bengaluru", 0, 0));
  }
}
