package com.ctcsalarycalculator.api.keys;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Creates and checks API keys. The secret part is 256 random bits, so a fast SHA-256 hash is the
 * right way to store it (slow password hashes like bcrypt exist for guessable, human-chosen
 * secrets); the comparison is constant-time.
 */
@Service
public class ApiKeyService {
  static final String KEY_PREFIX = "ctc_";
  private static final String ALPHANUMERIC =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  private static final int PREFIX_LENGTH = 8;
  private static final int SECRET_BYTES = 32;

  private final ApiKeyRepository keys;
  private final SecureRandom random;
  private final Clock clock;

  public ApiKeyService(ApiKeyRepository keys, SecureRandom random, Clock clock) {
    this.keys = keys;
    this.random = random;
    this.clock = clock;
  }

  /** @param apiKey the full key, returned once and never stored */
  public record CreatedKey(ApiKey key, String apiKey) {}

  @Transactional
  public CreatedKey create(String label) {
    String prefix;
    do {
      prefix = randomAlphanumeric(PREFIX_LENGTH);
    } while (keys.existsByPrefix(prefix));
    byte[] secretBytes = new byte[SECRET_BYTES];
    random.nextBytes(secretBytes);
    String secret = Base64.getUrlEncoder().withoutPadding().encodeToString(secretBytes);

    ApiKey key = new ApiKey(UUID.randomUUID(), prefix, sha256(secret), label, clock.instant());
    keys.save(key);
    return new CreatedKey(key, KEY_PREFIX + prefix + "_" + secret);
  }

  /** The key's record if the full key is valid and not revoked; records when it was last used. */
  @Transactional
  public Optional<ApiKey> authenticate(String apiKey) {
    if (apiKey == null || !apiKey.startsWith(KEY_PREFIX)) {
      return Optional.empty();
    }
    // The secret is base64url and may itself contain "_", so split at most twice.
    String[] parts = apiKey.substring(KEY_PREFIX.length()).split("_", 2);
    if (parts.length != 2 || parts[0].length() != PREFIX_LENGTH || parts[1].isEmpty()) {
      return Optional.empty();
    }
    return keys.findByPrefix(parts[0])
        .filter(key -> !key.isRevoked())
        .filter(key -> matches(parts[1], key.getKeyHash()))
        .map(
            key -> {
              key.markUsed(clock.instant());
              return key;
            });
  }

  private static boolean matches(String secret, String storedHash) {
    return MessageDigest.isEqual(
        sha256(secret).getBytes(StandardCharsets.US_ASCII),
        storedHash.getBytes(StandardCharsets.US_ASCII));
  }

  static String sha256(String value) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("Every JVM supports SHA-256", e);
    }
  }

  private String randomAlphanumeric(int length) {
    StringBuilder out = new StringBuilder(length);
    for (int i = 0; i < length; i++) {
      out.append(ALPHANUMERIC.charAt(random.nextInt(ALPHANUMERIC.length())));
    }
    return out.toString();
  }
}
