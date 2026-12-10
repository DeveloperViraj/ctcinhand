package com.ctcsalarycalculator.api.shares;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.ColumnTransformer;

/** A calculation saved for sharing: the input and a snapshot of the result, as JSON. */
@Entity
@Table(name = "saved_calculations")
public class SavedCalculation {

  @Id
  @Column(length = 16)
  private String id;

  @Column(name = "api_key_id", nullable = false)
  private UUID apiKeyId;

  @Column(nullable = false, columnDefinition = "jsonb")
  @ColumnTransformer(write = "?::jsonb")
  private String input;

  @Column(nullable = false, columnDefinition = "jsonb")
  @ColumnTransformer(write = "?::jsonb")
  private String result;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected SavedCalculation() {}

  public SavedCalculation(
      String id, UUID apiKeyId, String input, String result, Instant createdAt) {
    this.id = id;
    this.apiKeyId = apiKeyId;
    this.input = input;
    this.result = result;
    this.createdAt = createdAt;
  }

  public String getId() {
    return id;
  }

  public UUID getApiKeyId() {
    return apiKeyId;
  }

  public String getInput() {
    return input;
  }

  public String getResult() {
    return result;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
