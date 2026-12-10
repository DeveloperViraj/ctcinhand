package com.ctcsalarycalculator.api.keys;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ApiKeyServiceTest {
  private static final Instant NOW = Instant.parse("2026-12-10T10:00:00Z");

  @Mock ApiKeyRepository repository;
  ApiKeyService service;

  @BeforeEach
  void setUp() {
    service =
        new ApiKeyService(repository, new SecureRandom(), Clock.fixed(NOW, ZoneOffset.UTC));
  }

  @Test
  void storesOnlyAHashOfTheSecret() {
    when(repository.existsByPrefix(anyString())).thenReturn(false);

    ApiKeyService.CreatedKey created = service.create("my app");

    ArgumentCaptor<ApiKey> saved = ArgumentCaptor.forClass(ApiKey.class);
    verify(repository).save(saved.capture());
    ApiKey key = saved.getValue();
    String secret = created.apiKey().substring(("ctc_" + key.getPrefix() + "_").length());

    assertThat(created.apiKey()).startsWith("ctc_" + key.getPrefix() + "_");
    assertThat(secret).hasSizeGreaterThanOrEqualTo(43); // 256 bits, base64url
    assertThat(key.getKeyHash()).isEqualTo(ApiKeyService.sha256(secret)).doesNotContain(secret);
    assertThat(key.getLabel()).isEqualTo("my app");
    assertThat(key.getCreatedAt()).isEqualTo(NOW);
  }

  @Test
  void acceptsTheKeyItIssuedAndRecordsTheUse() {
    ApiKeyService.CreatedKey created = createKey();
    when(repository.findByPrefix(created.key().getPrefix())).thenReturn(Optional.of(created.key()));

    assertThat(service.authenticate(created.apiKey())).contains(created.key());
    assertThat(created.key().getLastUsedAt()).isEqualTo(NOW);
  }

  @Test
  void rejectsAWrongSecret() {
    ApiKeyService.CreatedKey created = createKey();
    when(repository.findByPrefix(created.key().getPrefix())).thenReturn(Optional.of(created.key()));
    String key = created.apiKey();
    char last = key.charAt(key.length() - 1);
    String tampered = key.substring(0, key.length() - 1) + (last == 'A' ? 'B' : 'A');

    assertThat(service.authenticate(tampered)).isEmpty();
  }

  @Test
  void rejectsARevokedKey() {
    ApiKeyService.CreatedKey created = createKey();
    created.key().revoke();
    when(repository.findByPrefix(created.key().getPrefix())).thenReturn(Optional.of(created.key()));

    assertThat(service.authenticate(created.apiKey())).isEmpty();
  }

  @ParameterizedTest
  @NullSource
  @ValueSource(strings = {"", "abc", "ctc_", "ctc_short_secret", "ctc_ABCDEFGH_", "xyz_ABCDEFGH_s"})
  void rejectsMalformedKeysWithoutTouchingTheDatabase(String key) {
    assertThat(service.authenticate(key)).isEmpty();
    verifyNoInteractions(repository);
  }

  private ApiKeyService.CreatedKey createKey() {
    when(repository.existsByPrefix(anyString())).thenReturn(false);
    when(repository.save(any(ApiKey.class))).thenAnswer(call -> call.getArgument(0));
    return service.create("test");
  }
}
