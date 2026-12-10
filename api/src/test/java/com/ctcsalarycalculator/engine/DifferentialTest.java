package com.ctcsalarycalculator.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Differential test: the website's TypeScript engine and this Java port must agree on every result
 * for thousands of random salaries.
 *
 * <p>scripts/diff-fixtures.ts runs the TypeScript engine on 10,000 random inputs (plus hand-picked
 * edge cases and in-hand-to-CTC searches) and writes each input and result as a line of JSON. This
 * test recomputes every one in Java and compares the whole result tree, field by field: numbers to
 * within half a paisa, and strings (including every notice and error message) and flags exactly. A
 * mismatch is a bug in one of the two engines.
 *
 * <p>Without the fixtures file the test is skipped, unless {@code -Ddiff.required=true} (as in CI).
 */
class DifferentialTest {
  /** Half a paisa. The engines run the same IEEE arithmetic in the same order, so this is generous. */
  private static final double TOLERANCE = 0.005;

  private static final int MAX_REPORTED = 25;
  private static final JsonMapper JSON = JsonMapper.builder().build();

  @Test
  void javaEngineMatchesTheTypeScriptEngine() throws IOException {
    Path fixtures = Path.of(System.getProperty("diff.fixtures", "../build/diff-fixtures.ndjson"));
    if (!Files.exists(fixtures)) {
      if (Boolean.getBoolean("diff.required")) {
        fail("Differential fixtures not found at " + fixtures.toAbsolutePath());
      }
      Assumptions.abort(
          "No fixtures at " + fixtures.toAbsolutePath() + "; run npm run diff:fixtures first");
    }

    List<String> mismatches = new ArrayList<>();
    int calculations = 0;
    int searches = 0;
    JsonNode meta = null;
    try (BufferedReader reader = Files.newBufferedReader(fixtures)) {
      String line;
      int lineNumber = 0;
      while ((line = reader.readLine()) != null) {
        lineNumber++;
        if (line.isBlank()) {
          continue;
        }
        JsonNode record = JSON.readTree(line);
        String where = "line " + lineNumber;
        switch (record.get("kind").asString()) {
          case "meta" -> meta = record;
          case "calculate" -> {
            calculations++;
            Calculator.Result result = Calculator.calculate(input(record.get("input")));
            compare(record.get("result"), JSON.valueToTree(result), where + " $", mismatches);
          }
          case "reverse" -> {
            searches++;
            Optional<ReverseSolver.Outcome> outcome =
                ReverseSolver.ctcForInHand(query(record.get("query")));
            JsonNode actual = JSON.valueToTree(outcome.orElse(null));
            compare(record.get("outcome"), actual, where + " $", mismatches);
          }
          default -> fail("Unknown record kind on " + where);
        }
      }
    }

    assertThat(meta).as("fixture header").isNotNull();
    assertThat(meta.get("states").values().stream().map(JsonNode::asString))
        .as("state codes")
        .containsExactlyElementsOf(
            ProfessionalTax.STATES.stream().map(ProfessionalTax.StateInfo::code).toList());
    assertThat(meta.get("cities").values().stream().map(JsonNode::asString))
        .as("city values")
        .containsExactlyElementsOf(Cities.KNOWN);
    assertThat(calculations).isGreaterThanOrEqualTo(meta.get("count").asInt());
    assertThat(searches).isGreaterThanOrEqualTo(meta.get("reverseCount").asInt());
    assertThat(mismatches)
        .as(
            "Java and TypeScript disagree (seed %s; first %d differences shown)",
            meta.get("seed").asString(),
            MAX_REPORTED)
        .isEmpty();
  }

  static void compare(JsonNode expected, JsonNode actual, String path, List<String> out) {
    if (out.size() >= MAX_REPORTED) {
      return;
    }
    if (isAbsent(expected) && isAbsent(actual)) {
      return;
    }
    if (isAbsent(expected) || isAbsent(actual)) {
      out.add(path + ": expected " + expected + " but was " + actual);
      return;
    }
    if (expected.isNumber() && actual.isNumber()) {
      if (Math.abs(expected.doubleValue() - actual.doubleValue()) > TOLERANCE) {
        out.add(path + ": expected " + expected + " but was " + actual);
      }
      return;
    }
    if (expected.isObject() && actual.isObject()) {
      Set<String> keys = new LinkedHashSet<>(expected.propertyNames());
      keys.addAll(actual.propertyNames());
      // The results echo their input; the fixtures leave those copies out.
      keys.remove("input");
      for (String key : keys) {
        compare(expected.get(key), actual.get(key), path + "." + key, out);
      }
      return;
    }
    if (expected.isArray() && actual.isArray()) {
      if (expected.size() != actual.size()) {
        out.add(path + ": expected " + expected.size() + " items but was " + actual.size());
        return;
      }
      for (int i = 0; i < expected.size(); i++) {
        compare(expected.get(i), actual.get(i), path + "[" + i + "]", out);
      }
      return;
    }
    if (!expected.equals(actual)) {
      out.add(path + ": expected " + expected + " but was " + actual);
    }
  }

  private static boolean isAbsent(JsonNode node) {
    return node == null || node.isNull() || node.isMissingNode();
  }

  static CalculatorInput input(JsonNode n) {
    JsonNode deductions = n.get("deductions");
    JsonNode special = n.get("specialAllowance");
    JsonNode override = n.get("ptOverrideMonthly");
    JsonNode bonus = n.get("joiningBonus");
    return new CalculatorInput(
        n.get("ctc").asDouble(),
        isAbsent(bonus) ? 0 : bonus.asDouble(),
        component(n.get("basic")),
        component(n.get("hra")),
        component(n.get("lta")),
        component(n.get("variable")),
        component(n.get("employerNps")),
        special.isString() ? null : component(special),
        PfMode.from(n.get("pfMode").asString()),
        n.get("employerPfInCtc").asBoolean(),
        n.get("employerEsiInCtc").asBoolean(),
        n.get("gratuityInCtc").asBoolean(),
        n.get("specialAllowanceAsWages").asBoolean(),
        n.get("age").asInt(),
        n.get("resident").asBoolean(),
        EmployerType.from(n.get("employerType").asString()),
        EmploymentType.from(n.get("employmentType").asString()),
        n.get("yearsOfService").asDouble(),
        n.get("disabled").asBoolean(),
        n.get("stateCode").asString(),
        n.get("city").asString(),
        n.get("monthlyRent").asDouble(),
        PtCategory.from(n.get("ptCategory").asString()),
        isAbsent(override) ? null : override.asDouble(),
        new Deductions.Inputs(
            deductions.get("sec80C").asDouble(),
            deductions.get("nps80CCD1B").asDouble(),
            deductions.get("healthInsurance").asDouble(),
            deductions.get("selfOccupiedInterest").asDouble()));
  }

  private static ComponentValue component(JsonNode n) {
    return new ComponentValue(
        ComponentValue.Unit.from(n.get("unit").asString()), n.get("value").asDouble());
  }

  private static ReverseSolver.Query query(JsonNode n) {
    return new ReverseSolver.Query(
        n.get("inHand").asDouble(),
        n.get("stateCode").asString(),
        n.get("city").asString(),
        n.get("monthlyRent").asDouble(),
        n.get("variablePercent").asDouble());
  }
}
