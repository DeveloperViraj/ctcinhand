package com.ctcsalarycalculator.api.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ctcsalarycalculator.api.config.ApiProperties;
import com.ctcsalarycalculator.api.keys.ApiKey;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidationException;

/** Tokens the service issues must pass the same decoder the resource server uses, and no other. */
class TokenServiceTest {
  private static final ApiProperties.Limit ANY = new ApiProperties.Limit(1, Duration.ofMinutes(1));
  private static final ApiKey KEY =
      new ApiKey(UUID.randomUUID(), "AbCd1234", "hash", "test", Instant.EPOCH);

  private static ApiProperties properties(String secret, String issuer) {
    return new ApiProperties(
        new ApiProperties.Jwt(secret, issuer, Duration.ofHours(1)),
        new ApiProperties.RateLimits(ANY, ANY, ANY, ANY),
        false);
  }

  private static final ApiProperties PROPS =
      properties("a-secret-of-at-least-thirty-two-characters", "https://api.test");
  private final SecurityConfig config = new SecurityConfig();

  @Test
  void issuesTokensTheDecoderAccepts() {
    TokenService tokens = new TokenService(config.jwtEncoder(PROPS), PROPS, Clock.systemUTC());

    TokenService.AccessToken token = tokens.issue(KEY);
    Jwt jwt = config.jwtDecoder(PROPS).decode(token.accessToken());

    assertThat(token.tokenType()).isEqualTo("Bearer");
    assertThat(token.expiresIn()).isEqualTo(3600);
    assertThat(jwt.getSubject()).isEqualTo(KEY.getId().toString());
    assertThat(jwt.getClaimAsString("scope")).isEqualTo("calculate");
    assertThat(jwt.getClaimAsString("key_prefix")).isEqualTo("AbCd1234");
  }

  @Test
  void rejectsExpiredTokens() {
    Clock twoHoursAgo = Clock.fixed(Instant.now().minus(Duration.ofHours(2)), ZoneOffset.UTC);
    String token =
        new TokenService(config.jwtEncoder(PROPS), PROPS, twoHoursAgo).issue(KEY).accessToken();

    assertThatThrownBy(() -> config.jwtDecoder(PROPS).decode(token))
        .isInstanceOf(JwtValidationException.class);
  }

  @Test
  void rejectsTokensFromAnotherIssuerOrSignedWithAnotherKey() {
    ApiProperties otherIssuer =
        properties("a-secret-of-at-least-thirty-two-characters", "https://evil.test");
    ApiProperties otherKey = properties("another-secret-of-at-least-32-characters", "https://api.test");
    JwtDecoder decoder = config.jwtDecoder(PROPS);

    String wrongIssuer =
        new TokenService(config.jwtEncoder(otherIssuer), otherIssuer, Clock.systemUTC())
            .issue(KEY)
            .accessToken();
    String wrongKey =
        new TokenService(config.jwtEncoder(otherKey), otherKey, Clock.systemUTC())
            .issue(KEY)
            .accessToken();

    assertThatThrownBy(() -> decoder.decode(wrongIssuer)).isInstanceOf(JwtValidationException.class);
    assertThatThrownBy(() -> decoder.decode(wrongKey)).hasMessageContaining("signature");
  }
}
