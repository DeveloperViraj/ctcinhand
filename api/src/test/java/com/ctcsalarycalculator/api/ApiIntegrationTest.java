package com.ctcsalarycalculator.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The whole application against a real PostgreSQL in Docker (Testcontainers): Flyway migrations,
 * JPA, key creation, the JWT exchange, saving and reading back a shared calculation, the OpenAPI
 * document and rate limiting. Skipped on machines without Docker; always runs in CI.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers(disabledWithoutDocker = true)
@TestPropertySource(properties = {"ctc.rate-limit.create-key.requests=3"})
class ApiIntegrationTest {

  @Container @ServiceConnection
  static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

  @Autowired MockMvc mvc;
  @Autowired JsonMapper json;

  private static RequestPostProcessor from(String ip) {
    return request -> {
      request.setRemoteAddr(ip);
      return request;
    };
  }

  private JsonNode postJson(String path, String body, int expectedStatus, String token, String ip)
      throws Exception {
    var request =
        post(path).contentType(MediaType.APPLICATION_JSON).content(body).with(from(ip));
    if (token != null) {
      request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
    }
    String response =
        mvc.perform(request)
            .andExpect(status().is(expectedStatus))
            .andReturn()
            .getResponse()
            .getContentAsString();
    return json.readTree(response);
  }

  @Test
  void keyToTokenToCalculationToSharedLink() throws Exception {
    String apiKey =
        postJson("/api/v1/keys", "{\"label\": \"integration\"}", 201, null, "10.0.0.1")
            .get("apiKey")
            .asString();
    String token =
        postJson("/api/v1/auth/token", "{\"apiKey\": \"" + apiKey + "\"}", 200, null, "10.0.0.1")
            .get("accessToken")
            .asString();

    JsonNode result =
        postJson("/api/v1/calculate", "{\"ctc\": 1800000}", 200, token, "10.0.0.1");
    double monthly = result.at("/regimes/new/monthlyTakeHome").asDouble();
    assertThat(monthly).isGreaterThan(1_00_000);

    JsonNode shared =
        postJson("/api/v1/calculations", "{\"ctc\": 1800000}", 201, token, "10.0.0.1");
    String id = shared.get("id").asString();
    assertThat(id).matches("[A-Za-z0-9]{10}");

    mvc.perform(get("/api/v1/calculations/" + id))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.input.ctc").value(1_800_000))
        .andExpect(jsonPath("$.result.regimes.new.monthlyTakeHome").value(monthly));
    mvc.perform(get("/api/v1/calculations/Nope000000")).andExpect(status().isNotFound());
  }

  @Test
  void aForgedOrMissingTokenIsRejected() throws Exception {
    postJson("/api/v1/auth/token", "{\"apiKey\": \"ctc_AAAAAAAA_forged\"}", 401, null, "10.0.0.2");
    postJson("/api/v1/calculate", "{\"ctc\": 1200000}", 401, "not.a.jwt", "10.0.0.2");
  }

  @Test
  void keyCreationIsRateLimitedPerAddress() throws Exception {
    for (int i = 0; i < 3; i++) {
      postJson("/api/v1/keys", "{\"label\": \"k" + i + "\"}", 201, null, "10.0.0.3");
    }
    JsonNode limited = postJson("/api/v1/keys", "{\"label\": \"k4\"}", 429, null, "10.0.0.3");
    assertThat(limited.get("detail").asString()).startsWith("Rate limit of 3 requests per hour");
    // Another address has its own allowance.
    postJson("/api/v1/keys", "{\"label\": \"other\"}", 201, null, "10.0.0.4");
  }

  @Test
  void publishesOpenApiDocsAndHealth() throws Exception {
    mvc.perform(get("/v3/api-docs"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.paths['/api/v1/calculate'].post").exists())
        .andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"));
    mvc.perform(get("/actuator/health"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("UP"));
  }
}
