package com.ctcsalarycalculator.api;

import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.startsWith;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ctcsalarycalculator.api.calculations.CalculationController;
import com.ctcsalarycalculator.api.calculations.CalculationService;
import com.ctcsalarycalculator.api.calculations.TaxRulesController;
import com.ctcsalarycalculator.api.config.AppConfig;
import com.ctcsalarycalculator.api.keys.ApiKey;
import com.ctcsalarycalculator.api.keys.ApiKeyService;
import com.ctcsalarycalculator.api.keys.KeyController;
import com.ctcsalarycalculator.api.security.ProblemResponses;
import com.ctcsalarycalculator.api.security.SecurityConfig;
import com.ctcsalarycalculator.api.security.TokenService;
import com.ctcsalarycalculator.api.shares.SavedCalculationController;
import com.ctcsalarycalculator.api.shares.SavedCalculationService;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * The web layer with its real security, validation and error handling, and the real engine. The
 * database-backed services are Mockito mocks; ApiIntegrationTest covers them against PostgreSQL.
 */
@WebMvcTest(
    controllers = {
      CalculationController.class,
      TaxRulesController.class,
      KeyController.class,
      SavedCalculationController.class
    })
@Import({SecurityConfig.class, ProblemResponses.class, CalculationService.class, AppConfig.class})
class ApiWebTest {
  private static final UUID KEY_ID = UUID.randomUUID();

  @Autowired MockMvc mvc;
  @MockitoBean ApiKeyService keys;
  @MockitoBean TokenService tokens;
  @MockitoBean SavedCalculationService saved;

  private static RequestPostProcessor caller() {
    return jwt()
        .jwt(token -> token.subject(KEY_ID.toString()))
        .authorities(new SimpleGrantedAuthority(SecurityConfig.CALCULATE_AUTHORITY));
  }

  private static MockHttpServletRequestBuilder postJson(String path, String body) {
    return post(path).contentType(MediaType.APPLICATION_JSON).content(body);
  }

  @Test
  void taxRulesArePublic() throws Exception {
    mvc.perform(get("/api/v1/rules/2026-27"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.taxYear").value("2026-27"))
        .andExpect(jsonPath("$.regimes.new.standardDeduction").value(75_000))
        .andExpect(jsonPath("$.regimes.new.slabs.everyone[6].to").doesNotExist())
        .andExpect(jsonPath("$.states", hasSize(36)))
        .andExpect(jsonPath("$.cities", hasItem("Bengaluru")));
  }

  @Test
  void otherTaxYearsAreNotFound() throws Exception {
    mvc.perform(get("/api/v1/rules/2030-31"))
        .andExpect(status().isNotFound())
        .andExpect(content().contentType(MediaType.APPLICATION_PROBLEM_JSON))
        .andExpect(jsonPath("$.detail").value("Only tax year 2026-27 is available."));
  }

  @Test
  void calculatingNeedsAToken() throws Exception {
    mvc.perform(postJson("/api/v1/calculate", "{\"ctc\": 1200000}"))
        .andExpect(status().isUnauthorized())
        .andExpect(header().string("WWW-Authenticate", "Bearer"))
        .andExpect(content().contentType(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void aTokenWithoutTheCalculateScopeIsForbidden() throws Exception {
    mvc.perform(postJson("/api/v1/calculate", "{\"ctc\": 1200000}").with(jwt()))
        .andExpect(status().isForbidden());
  }

  @Test
  void calculatesWithQuickModeDefaults() throws Exception {
    mvc.perform(postJson("/api/v1/calculate", "{\"ctc\": 1200000}").with(caller()))
        .andExpect(status().isOk())
        .andExpect(header().string("X-RateLimit-Limit", "60"))
        .andExpect(jsonPath("$.better").value("new"))
        .andExpect(jsonPath("$.regimes.new.tax.totalTax").value(0))
        .andExpect(jsonPath("$.professionalTax.annual").value(2_500))
        .andExpect(jsonPath("$.professionalTax.monthly", hasSize(12)))
        .andExpect(jsonPath("$.errors", hasSize(0)));
  }

  @Test
  void reportsEveryInvalidField() throws Exception {
    String body =
        """
        {"age": 5, "stateCode": "XX", "city": "Bangalore",
         "basic": {"unit": "percent", "value": 150}}
        """;
    mvc.perform(postJson("/api/v1/calculate", body).with(caller()))
        .andExpect(status().isBadRequest())
        .andExpect(content().contentType(MediaType.APPLICATION_PROBLEM_JSON))
        .andExpect(jsonPath("$.errors.ctc").exists())
        .andExpect(jsonPath("$.errors.age").exists())
        .andExpect(jsonPath("$.errors.stateCode").exists())
        .andExpect(jsonPath("$.errors.city").exists())
        .andExpect(jsonPath("$.errors['basic.percentWithinRange']").exists());
  }

  @Test
  void rejectsMisspeltFieldsAndUnknownCodes() throws Exception {
    mvc.perform(postJson("/api/v1/calculate", "{\"ctc\": 1200000, \"monthlyrent\": 5}").with(caller()))
        .andExpect(status().isBadRequest());
    mvc.perform(postJson("/api/v1/calculate", "{\"ctc\": 1200000, \"pfMode\": \"sometimes\"}").with(caller()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.detail", startsWith("The request body is not valid JSON")));
  }

  @Test
  void aStructureThatDoesNotAddUpIsUnprocessable() throws Exception {
    String body =
        """
        {"ctc": 1200000, "basic": {"unit": "percent", "value": 80},
         "hra": {"unit": "percent", "value": 50}}
        """;
    mvc.perform(postJson("/api/v1/calculate", body).with(caller()))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.errors[0]", startsWith("The components you entered add up")));
  }

  @Test
  void findsTheCtcForAnInHandSalary() throws Exception {
    mvc.perform(postJson("/api/v1/reverse", "{\"inHand\": 30000}").with(caller()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ctc").value(4_30_000))
        .andExpect(jsonPath("$.regime").value("new"));
  }

  @Test
  void createsKeys() throws Exception {
    ApiKey key = new ApiKey(KEY_ID, "AbCd1234", "hash", "my app", Instant.EPOCH);
    when(keys.create("my app"))
        .thenReturn(new ApiKeyService.CreatedKey(key, "ctc_AbCd1234_secret"));

    mvc.perform(postJson("/api/v1/keys", "{\"label\": \"  my app \"}"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.apiKey").value("ctc_AbCd1234_secret"))
        .andExpect(jsonPath("$.id").value(KEY_ID.toString()));
  }

  @Test
  void anInvalidKeyGetsNoToken() throws Exception {
    when(keys.authenticate("ctc_nope")).thenReturn(Optional.empty());

    mvc.perform(postJson("/api/v1/auth/token", "{\"apiKey\": \"ctc_nope\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.detail").value("That API key is not valid."));
  }

  @Test
  void savesCalculationsUnderTheCallersKey() throws Exception {
    JsonNodeFactory nodes = JsonNodeFactory.instance;
    when(saved.save(any(), eq(KEY_ID)))
        .thenReturn(
            new SavedCalculationService.Shared(
                "Ab12Cd34Ef", Instant.EPOCH, nodes.objectNode(), nodes.objectNode()));

    mvc.perform(postJson("/api/v1/calculations", "{\"ctc\": 1200000}").with(caller()))
        .andExpect(status().isCreated())
        .andExpect(header().string("Location", "/api/v1/calculations/Ab12Cd34Ef"));
  }
}
