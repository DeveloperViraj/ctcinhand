package com.ctcsalarycalculator.api.keys;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * An API key. The key itself is "ctc_{prefix}_{secret}"; only the prefix (to find the row) and a
 * SHA-256 hash of the secret are stored, so a database leak does not leak working keys.
 */
@Entity
@Table(name = "api_keys")
public class ApiKey {

  @Id private UUID id;

  @Column(nullable = false, unique = true, length = 16)
  private String prefix;

  @Column(name = "key_hash", nullable = false, length = 64)
  private String keyHash;

  @Column(nullable = false, length = 80)
  private String label;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "last_used_at")
  private Instant lastUsedAt;

  @Column(nullable = false)
  private boolean revoked;

  protected ApiKey() {}

  public ApiKey(UUID id, String prefix, String keyHash, String label, Instant createdAt) {
    this.id = id;
    this.prefix = prefix;
    this.keyHash = keyHash;
    this.label = label;
    this.createdAt = createdAt;
  }

  public UUID getId() {
    return id;
  }

  public String getPrefix() {
    return prefix;
  }

  public String getKeyHash() {
    return keyHash;
  }

  public String getLabel() {
    return label;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Instant getLastUsedAt() {
    return lastUsedAt;
  }

  public boolean isRevoked() {
    return revoked;
  }

  public void markUsed(Instant when) {
    lastUsedAt = when;
  }

  public void revoke() {
    revoked = true;
  }
}
