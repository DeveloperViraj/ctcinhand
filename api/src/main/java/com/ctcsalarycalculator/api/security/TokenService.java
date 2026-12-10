package com.ctcsalarycalculator.api.security;

import com.ctcsalarycalculator.api.config.ApiProperties;
import com.ctcsalarycalculator.api.keys.ApiKey;
import java.time.Clock;
import java.time.Instant;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;

/** Issues the short-lived access tokens that the calculation endpoints require. */
@Service
public class TokenService {
  private final JwtEncoder encoder;
  private final ApiProperties properties;
  private final Clock clock;

  public TokenService(JwtEncoder encoder, ApiProperties properties, Clock clock) {
    this.encoder = encoder;
    this.properties = properties;
    this.clock = clock;
  }

  /** @param expiresIn seconds until the token expires */
  public record AccessToken(String accessToken, String tokenType, long expiresIn) {}

  public AccessToken issue(ApiKey key) {
    Instant now = clock.instant();
    ApiProperties.Jwt jwt = properties.jwt();
    JwtClaimsSet claims =
        JwtClaimsSet.builder()
            .issuer(jwt.issuer())
            .issuedAt(now)
            .expiresAt(now.plus(jwt.ttl()))
            .subject(key.getId().toString())
            .claim("scope", "calculate")
            .claim("key_prefix", key.getPrefix())
            .build();
    String token =
        encoder
            .encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
            .getTokenValue();
    return new AccessToken(token, "Bearer", jwt.ttl().toSeconds());
  }
}
