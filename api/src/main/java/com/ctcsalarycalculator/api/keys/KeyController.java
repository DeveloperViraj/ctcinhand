package com.ctcsalarycalculator.api.keys;

import com.ctcsalarycalculator.api.security.TokenService;
import com.ctcsalarycalculator.api.security.TokenService.AccessToken;
import com.ctcsalarycalculator.api.web.ApiException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Access", description = "Get an API key, then trade it for a short-lived token")
public class KeyController {
  private final ApiKeyService keys;
  private final TokenService tokens;

  public KeyController(ApiKeyService keys, TokenService tokens) {
    this.keys = keys;
    this.tokens = tokens;
  }

  public record CreateKeyRequest(
      @Schema(description = "What the key is for, so you can tell keys apart", example = "my app")
          @NotBlank
          @Size(max = 80)
          String label) {}

  public record CreatedKeyResponse(
      UUID id,
      String label,
      Instant createdAt,
      @Schema(description = "The key itself. Shown once: store it now.") String apiKey) {}

  public record TokenRequest(@NotBlank String apiKey) {}

  @PostMapping("/keys")
  @ResponseStatus(HttpStatus.CREATED)
  @Operation(
      summary = "Create an API key",
      description = "No sign-up needed. Limited to a few keys per hour from one address.")
  public CreatedKeyResponse createKey(@Valid @RequestBody CreateKeyRequest request) {
    ApiKeyService.CreatedKey created = keys.create(request.label().strip());
    ApiKey key = created.key();
    return new CreatedKeyResponse(
        key.getId(), key.getLabel(), key.getCreatedAt(), created.apiKey());
  }

  @PostMapping("/auth/token")
  @Operation(
      summary = "Exchange an API key for an access token",
      description = "Send the token as 'Authorization: Bearer <token>'. It expires after an hour.")
  public AccessToken token(@Valid @RequestBody TokenRequest request) {
    return keys.authenticate(request.apiKey())
        .map(tokens::issue)
        .orElseThrow(
            () -> new ApiException(HttpStatus.UNAUTHORIZED, "That API key is not valid."));
  }
}
