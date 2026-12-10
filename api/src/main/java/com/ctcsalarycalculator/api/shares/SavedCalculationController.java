package com.ctcsalarycalculator.api.shares;

import com.ctcsalarycalculator.api.calculations.CalculateRequest;
import com.ctcsalarycalculator.api.config.OpenApiConfig;
import com.ctcsalarycalculator.api.web.ApiException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/calculations")
@Tag(name = "Shared calculations", description = "Save a calculation and share it by link")
public class SavedCalculationController {
  private final SavedCalculationService saved;

  public SavedCalculationController(SavedCalculationService saved) {
    this.saved = saved;
  }

  @PostMapping
  @SecurityRequirement(name = OpenApiConfig.BEARER)
  @Operation(
      summary = "Save a calculation",
      description = "Calculates and stores the result. Anyone with the id can read it back.")
  public ResponseEntity<SavedCalculationService.Shared> save(
      @Valid @RequestBody CalculateRequest request, @AuthenticationPrincipal Jwt token) {
    SavedCalculationService.Shared shared =
        saved.save(request.toInput(), UUID.fromString(token.getSubject()));
    return ResponseEntity.created(URI.create("/api/v1/calculations/" + shared.id())).body(shared);
  }

  @GetMapping("/{id}")
  @Operation(summary = "Read a saved calculation", description = "Public: no token needed.")
  public SavedCalculationService.Shared get(@PathVariable String id) {
    return saved
        .find(id)
        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "No saved calculation " + id));
  }
}
