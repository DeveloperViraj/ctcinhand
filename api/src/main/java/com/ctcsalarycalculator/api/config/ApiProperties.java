package com.ctcsalarycalculator.api.config;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Settings under {@code ctc.*}. The app refuses to start without a JWT secret of at least 32
 * characters, so a deployment can never fall back to a guessable key.
 *
 * @param trustCloudflareIp take the client IP from Cloudflare's CF-Connecting-IP header when a
 *     request comes from one of Cloudflare's own addresses (never from anyone else's)
 */
@Validated
@ConfigurationProperties("ctc")
public record ApiProperties(
    @Valid @NotNull Jwt jwt, @Valid @NotNull RateLimits rateLimit, boolean trustCloudflareIp) {

  /** HS256 signing for the short-lived access tokens issued in exchange for an API key. */
  public record Jwt(
      @NotBlank @Size(min = 32, message = "must be at least 32 characters") String secret,
      @NotBlank String issuer,
      @NotNull Duration ttl) {

    public SecretKey key() {
      return new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }
  }

  /**
   * @param calculate per API key, for the calculation endpoints
   * @param publicRead per client IP, for the public GET endpoints
   * @param createKey per client IP, for signing up for a key
   * @param token per client IP, for exchanging a key for an access token
   */
  public record RateLimits(
      @Valid @NotNull Limit calculate,
      @Valid @NotNull Limit publicRead,
      @Valid @NotNull Limit createKey,
      @Valid @NotNull Limit token) {}

  public record Limit(@Positive int requests, @NotNull Duration per) {}
}
