package com.ctcsalarycalculator.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.ctcsalarycalculator.engine.IncomeTax.TaxpayerProfile;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Hand-worked figures, the same ones src/lib/tax/income-tax.test.ts checks for the website. */
class IncomeTaxTest {
  private static final TaxpayerProfile RESIDENT = new TaxpayerProfile(30, true);

  @Nested
  class SlabTax {
    @ParameterizedTest(name = "new regime on {0} is {1}")
    @CsvSource({
      "400000, 0",
      "800000, 20000",
      "1200000, 60000",
      "1600000, 120000",
      "2000000, 200000",
      "2400000, 300000",
      "3000000, 480000",
    })
    void newRegimeAtEachSlabBoundary(double income, double tax) {
      assertThat(IncomeTax.slabTax(income, Rates.NEW_REGIME_SLABS)).isCloseTo(tax, within(1e-6));
    }

    @Test
    void oldRegimeByAgeBand() {
      assertThat(IncomeTax.slabTax(5_00_000, Rates.OLD_REGIME_BELOW_60)).isEqualTo(12_500);
      assertThat(IncomeTax.slabTax(10_00_000, Rates.OLD_REGIME_BELOW_60)).isEqualTo(1_12_500);
      assertThat(IncomeTax.slabTax(8_00_000, Rates.OLD_REGIME_SENIOR)).isEqualTo(70_000);
      assertThat(IncomeTax.slabTax(8_00_000, Rates.OLD_REGIME_SUPER_SENIOR)).isEqualTo(60_000);
    }

    @Test
    void isZeroForZeroOrNegativeIncome() {
      assertThat(IncomeTax.slabTax(0, Rates.NEW_REGIME_SLABS)).isZero();
      assertThat(IncomeTax.compute(Regime.NEW, -50_000).totalTax()).isZero();
    }
  }

  @Test
  void standardDeductionNeverExceedsTheSalary() {
    assertThat(IncomeTax.standardDeduction(Regime.NEW, 10_00_000)).isEqualTo(75_000);
    assertThat(IncomeTax.standardDeduction(Regime.OLD, 10_00_000)).isEqualTo(50_000);
    assertThat(IncomeTax.standardDeduction(Regime.NEW, 40_000)).isEqualTo(40_000);
    assertThat(IncomeTax.standardDeduction(Regime.OLD, 0)).isZero();
  }

  @Nested
  class NewRegimeRebate {
    @Test
    void twelveLakhExactlyIsTaxFree() {
      IncomeTax.Result t = IncomeTax.compute(Regime.NEW, 12_00_000, RESIDENT);
      assertThat(t.slabTax()).isEqualTo(60_000);
      assertThat(t.rebate()).isEqualTo(60_000);
      assertThat(t.rebateIsMarginalRelief()).isFalse();
      assertThat(t.totalTax()).isZero();
    }

    @Test
    void marginalReliefCapsTaxAtTheExcessAndCessIsAddedAfter() {
      IncomeTax.Result t = IncomeTax.compute(Regime.NEW, 12_10_000, RESIDENT);
      assertThat(t.slabTax()).isEqualTo(61_500);
      assertThat(t.rebate()).isEqualTo(51_500);
      assertThat(t.rebateIsMarginalRelief()).isTrue();
      assertThat(t.taxAfterRebate()).isEqualTo(10_000);
      assertThat(t.cess()).isEqualTo(400);
      assertThat(t.totalTax()).isEqualTo(10_400);
    }

    @Test
    void matchesThePublishedTwelveLakhFifteenThousandExample() {
      IncomeTax.Result t = IncomeTax.compute(Regime.NEW, 12_15_000, RESIDENT);
      assertThat(t.slabTax()).isEqualTo(62_250);
      assertThat(t.taxAfterRebate()).isEqualTo(15_000);
      assertThat(Math.round(t.totalTax())).isEqualTo(15_600);
    }

    @Test
    void reliefSwitchesOffWellAboveTheLimit() {
      IncomeTax.Result t = IncomeTax.compute(Regime.NEW, 12_80_000, RESIDENT);
      assertThat(t.rebate()).isZero();
      assertThat(t.totalTax()).isCloseTo(74_880, within(1e-6));
    }

    @Test
    void nonResidentsGetNoRebate() {
      IncomeTax.Result t = IncomeTax.compute(Regime.NEW, 7_00_000, new TaxpayerProfile(30, false));
      assertThat(t.rebate()).isZero();
      assertThat(t.totalTax()).isCloseTo(15_600, within(1e-6));
    }
  }

  @Nested
  class OldRegimeRebate {
    @Test
    void fiveLakhExactlyIsTaxFree() {
      IncomeTax.Result t = IncomeTax.compute(Regime.OLD, 5_00_000, RESIDENT);
      assertThat(t.slabTax()).isEqualTo(12_500);
      assertThat(t.totalTax()).isZero();
    }

    @Test
    void hasNoMarginalRelief() {
      IncomeTax.Result t = IncomeTax.compute(Regime.OLD, 5_10_000, RESIDENT);
      assertThat(t.rebate()).isZero();
      assertThat(t.totalTax()).isPositive();
    }
  }

  @Test
  void surchargeMarginalReliefLimitsTheJumpAtFiftyLakh() {
    double atThreshold = IncomeTax.compute(Regime.NEW, 50_00_000).totalTax();
    IncomeTax.Result justAbove = IncomeTax.compute(Regime.NEW, 50_10_000);
    assertThat(justAbove.surchargeRate()).isEqualTo(0.1);
    assertThat(justAbove.surchargeMarginalRelief()).isPositive();
    // Tax + surcharge may rise by no more than the extra income (plus cess on it).
    assertThat(justAbove.totalTax() - atThreshold).isLessThanOrEqualTo(10_000 * 1.04 + 1e-6);
  }

  @Test
  void openEndedTopSlabHasNoUpperBound() {
    var slabs = IncomeTax.compute(Regime.NEW, 30_00_000).slabs();
    assertThat(slabs.getLast().to()).isNull();
    assertThat(slabs.getFirst().to()).isEqualTo(4_00_000);
  }
}
