package com.ctcsalarycalculator.engine;

import static org.assertj.core.api.Assertions.assertThat;

import com.ctcsalarycalculator.engine.ProfessionalTax.Status;
import java.util.List;
import org.junit.jupiter.api.Test;

class ProfessionalTaxTest {

  private static ProfessionalTax.Result pt(String state, double monthlyGross) {
    return pt(state, monthlyGross, 30, null);
  }

  private static ProfessionalTax.Result pt(
      String state, double monthlyGross, int age, String city) {
    return ProfessionalTax.compute(
        state, new ProfessionalTax.Input(monthlyGross, 0, age, PtCategory.MEN, true, city));
  }

  @Test
  void maharashtraChargesMoreInFebruary() {
    ProfessionalTax.Result r = pt("MH", 50_000);
    assertThat(r.status()).isEqualTo(Status.CALCULATED);
    assertThat(r.monthly().get(10)).isEqualTo(300);
    assertThat(r.annual()).isEqualTo(2_500);
  }

  @Test
  void westBengalSwitchesTablesInOctober() {
    ProfessionalTax.Result r = pt("WB", 1_50_000);
    assertThat(r.monthly().subList(0, 6)).containsOnly(200.0);
    assertThat(r.monthly().subList(6, 12)).containsOnly(208.0);
  }

  @Test
  void biharTakesTheWholeYearFromSeptember() {
    List<Double> monthly = pt("BR", 1_00_000).monthly();
    assertThat(monthly.get(5)).isEqualTo(2_500);
    assertThat(monthly.stream().mapToDouble(Double::doubleValue).sum()).isEqualTo(2_500);
  }

  @Test
  void ageExemptionsApply() {
    assertThat(pt("KA", 80_000, 61, null).status()).isEqualTo(Status.EXEMPT);
    assertThat(pt("MH", 80_000, 64, null).status()).isEqualTo(Status.CALCULATED);
  }

  @Test
  void statesThatDoNotLevyItSaySo() {
    ProfessionalTax.Result delhi = pt("DL", 80_000);
    assertThat(delhi.status()).isEqualTo(Status.NOT_LEVIED);
    assertThat(delhi.annual()).isZero();
    assertThat(pt("OR", 80_000).caveat()).contains("abolished");
  }

  @Test
  void unverifiedSchedulesAreNotGuessed() {
    assertThat(pt("ML", 80_000).status()).isEqualTo(Status.UNVERIFIED);
    assertThat(pt("TN", 80_000, 30, "Coimbatore").status()).isEqualTo(Status.UNVERIFIED);
  }

  @Test
  void chennaiIsChargedHalfYearly() {
    ProfessionalTax.Result r = pt("TN", 1_00_000, 30, "Chennai");
    assertThat(r.status()).isEqualTo(Status.CALCULATED);
    assertThat(r.monthly().get(5)).isEqualTo(1_250);
    assertThat(r.monthly().get(11)).isEqualTo(1_250);
    assertThat(r.annual()).isEqualTo(2_500);
  }
}
