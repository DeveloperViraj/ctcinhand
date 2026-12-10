package com.ctcsalarycalculator.api.security;

import com.ctcsalarycalculator.api.config.ApiProperties;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;

/**
 * Stateless JWT security. Clients trade an API key for a short-lived HS256 access token at
 * /api/v1/auth/token and send it as a bearer token; Spring's resource server validates the
 * signature, expiry and issuer on every request. No sessions, cookies or CSRF tokens.
 */
@Configuration(proxyBeanMethods = false)
public class SecurityConfig {

  public static final String CALCULATE_AUTHORITY = "SCOPE_calculate";

  @Bean
  SecurityFilterChain api(HttpSecurity http, ApiProperties properties, ProblemResponses problems)
      throws Exception {
    AuthenticationEntryPoint unauthorized =
        (request, response, e) -> {
          response.setHeader("WWW-Authenticate", "Bearer");
          problems.write(
              request,
              response,
              HttpStatus.UNAUTHORIZED,
              "Send a valid access token: Authorization: Bearer <token>. Get one from POST"
                  + " /api/v1/auth/token.");
        };
    AccessDeniedHandler forbidden =
        (request, response, e) ->
            problems.write(
                request, response, HttpStatus.FORBIDDEN, "This token cannot use this endpoint.");

    http.csrf(csrf -> csrf.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(
            auth ->
                auth.requestMatchers(
                        HttpMethod.POST,
                        "/api/v1/calculate",
                        "/api/v1/reverse",
                        "/api/v1/calculations")
                    .hasAuthority(CALCULATE_AUTHORITY)
                    .requestMatchers(HttpMethod.POST, "/api/v1/keys", "/api/v1/auth/token")
                    .permitAll()
                    .requestMatchers(HttpMethod.GET, "/api/v1/rules/**", "/api/v1/calculations/*")
                    .permitAll()
                    .requestMatchers(
                        "/",
                        "/docs",
                        "/docs/**",
                        "/swagger-ui/**",
                        "/v3/api-docs/**",
                        "/actuator/health/**",
                        "/error")
                    .permitAll()
                    .anyRequest()
                    .denyAll())
        .oauth2ResourceServer(
            oauth ->
                oauth
                    .jwt(Customizer.withDefaults())
                    .authenticationEntryPoint(unauthorized)
                    .accessDeniedHandler(forbidden))
        .exceptionHandling(e -> e.authenticationEntryPoint(unauthorized).accessDeniedHandler(forbidden))
        .addFilterAfter(
            new RateLimitFilter(properties, problems), BearerTokenAuthenticationFilter.class);
    return http.build();
  }

  @Bean
  JwtDecoder jwtDecoder(ApiProperties properties) {
    NimbusJwtDecoder decoder =
        NimbusJwtDecoder.withSecretKey(properties.jwt().key())
            .macAlgorithm(MacAlgorithm.HS256)
            .build();
    decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(properties.jwt().issuer()));
    return decoder;
  }

  @Bean
  JwtEncoder jwtEncoder(ApiProperties properties) {
    return new NimbusJwtEncoder(new ImmutableSecret<>(properties.jwt().key()));
  }
}
