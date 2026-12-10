package com.ctcsalarycalculator.api.shares;

import com.ctcsalarycalculator.api.calculations.CalculationService;
import com.ctcsalarycalculator.engine.Calculator;
import com.ctcsalarycalculator.engine.CalculatorInput;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Saves calculations under short random ids that are safe to put in a link. */
@Service
public class SavedCalculationService {
  private static final String ALPHANUMERIC =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  private static final int ID_LENGTH = 10;
  private static final Pattern ID = Pattern.compile("[A-Za-z0-9]{" + ID_LENGTH + "}");

  private final SavedCalculationRepository saved;
  private final CalculationService calculations;
  private final JsonMapper json;
  private final SecureRandom random;
  private final Clock clock;

  public SavedCalculationService(
      SavedCalculationRepository saved,
      CalculationService calculations,
      JsonMapper json,
      SecureRandom random,
      Clock clock) {
    this.saved = saved;
    this.calculations = calculations;
    this.json = json;
    this.random = random;
    this.clock = clock;
  }

  public record Shared(String id, Instant createdAt, JsonNode input, JsonNode result) {}

  @Transactional
  public Shared save(CalculatorInput input, UUID apiKeyId) {
    Calculator.Result result = calculations.calculate(input);
    String id;
    do {
      id = randomId();
    } while (saved.existsById(id));
    SavedCalculation row =
        new SavedCalculation(
            id,
            apiKeyId,
            json.writeValueAsString(input),
            json.writeValueAsString(result),
            clock.instant());
    saved.save(row);
    return toShared(row);
  }

  @Transactional(readOnly = true)
  public Optional<Shared> find(String id) {
    if (id == null || !ID.matcher(id).matches()) {
      return Optional.empty();
    }
    return saved.findById(id).map(this::toShared);
  }

  private Shared toShared(SavedCalculation row) {
    return new Shared(
        row.getId(),
        row.getCreatedAt(),
        json.readTree(row.getInput()),
        json.readTree(row.getResult()));
  }

  private String randomId() {
    StringBuilder out = new StringBuilder(ID_LENGTH);
    for (int i = 0; i < ID_LENGTH; i++) {
      out.append(ALPHANUMERIC.charAt(random.nextInt(ALPHANUMERIC.length())));
    }
    return out.toString();
  }
}
