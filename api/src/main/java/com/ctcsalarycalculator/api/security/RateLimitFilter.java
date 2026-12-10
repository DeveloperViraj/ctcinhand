package com.ctcsalarycalculator.api.security;

import com.ctcsalarycalculator.api.config.ApiProperties;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Token-bucket rate limits (Bucket4j): per API key for the calculation endpoints, per client IP for
 * everything public. Runs after bearer-token authentication so it knows which key is calling.
 * Buckets live in memory, which is right for a single instance; several instances would need a
 * shared store such as Redis.
 */
public class RateLimitFilter extends OncePerRequestFilter {

  private enum Plan {
    CALCULATE,
    PUBLIC_READ,
    CREATE_KEY,
    TOKEN
  }

  private final ApiProperties properties;
  private final ProblemResponses problems;
  private final Cache<String, Bucket> buckets =
      Caffeine.newBuilder().expireAfterAccess(Duration.ofHours(2)).maximumSize(100_000).build();

  public RateLimitFilter(ApiProperties properties, ProblemResponses problems) {
    this.properties = properties;
    this.problems = problems;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Plan plan = planFor(request);
    if (plan == null) {
      chain.doFilter(request, response);
      return;
    }
    ApiProperties.Limit limit = limitFor(plan);
    String caller = plan == Plan.CALCULATE ? keyOrIp(request) : "ip:" + clientIp(request);
    Bucket bucket = buckets.get(plan + "|" + caller, k -> newBucket(limit));
    ConsumptionProbe probe = bucket.tryConsumeAndReturnRemaining(1);

    response.setHeader("X-RateLimit-Limit", String.valueOf(limit.requests()));
    response.setHeader("X-RateLimit-Remaining", String.valueOf(probe.getRemainingTokens()));
    if (probe.isConsumed()) {
      chain.doFilter(request, response);
      return;
    }
    long retryAfter = Math.max(1, Duration.ofNanos(probe.getNanosToWaitForRefill()).toSeconds());
    response.setHeader("Retry-After", String.valueOf(retryAfter));
    problems.write(
        request,
        response,
        HttpStatus.TOO_MANY_REQUESTS,
        "Rate limit of "
            + limit.requests()
            + " requests per "
            + describe(limit.per())
            + " reached. Try again in "
            + retryAfter
            + " seconds.");
  }

  private static Plan planFor(HttpServletRequest request) {
    String path = request.getRequestURI().substring(request.getContextPath().length());
    String method = request.getMethod();
    if (!path.startsWith("/api/")) {
      return null;
    }
    if ("GET".equals(method)) {
      return Plan.PUBLIC_READ;
    }
    return switch (path) {
      case "/api/v1/keys" -> Plan.CREATE_KEY;
      case "/api/v1/auth/token" -> Plan.TOKEN;
      default -> Plan.CALCULATE;
    };
  }

  private ApiProperties.Limit limitFor(Plan plan) {
    ApiProperties.RateLimits limits = properties.rateLimit();
    return switch (plan) {
      case CALCULATE -> limits.calculate();
      case PUBLIC_READ -> limits.publicRead();
      case CREATE_KEY -> limits.createKey();
      case TOKEN -> limits.token();
    };
  }

  private static Bucket newBucket(ApiProperties.Limit limit) {
    return Bucket.builder()
        .addLimit(
            Bandwidth.builder()
                .capacity(limit.requests())
                .refillGreedy(limit.requests(), limit.per())
                .build())
        .build();
  }

  private String keyOrIp(HttpServletRequest request) {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth instanceof JwtAuthenticationToken jwt) {
      return "key:" + jwt.getToken().getSubject();
    }
    return "ip:" + clientIp(request);
  }

  private String clientIp(HttpServletRequest request) {
    String cloudflare = request.getHeader("CF-Connecting-IP");
    if (properties.trustCloudflareIp() && cloudflare != null && !cloudflare.isBlank()) {
      return cloudflare.trim();
    }
    return request.getRemoteAddr();
  }

  private static String describe(Duration per) {
    if (per.toHours() > 0 && per.toMinutesPart() == 0) {
      return per.toHours() == 1 ? "hour" : per.toHours() + " hours";
    }
    if (per.toMinutes() > 0 && per.toSecondsPart() == 0) {
      return per.toMinutes() == 1 ? "minute" : per.toMinutes() + " minutes";
    }
    return per.toSeconds() + " seconds";
  }
}
