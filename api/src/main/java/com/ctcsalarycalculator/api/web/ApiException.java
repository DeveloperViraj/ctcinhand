package com.ctcsalarycalculator.api.web;

import java.util.List;
import org.springframework.http.HttpStatus;

/**
 * An error with an HTTP status, rendered as an RFC 9457 problem by {@link ApiExceptionHandler}.
 *
 * @param errors extra messages, such as the engine's reasons a calculation cannot be done
 */
public class ApiException extends RuntimeException {
  private final HttpStatus status;
  private final List<String> errors;

  public ApiException(HttpStatus status, String detail) {
    this(status, detail, List.of());
  }

  public ApiException(HttpStatus status, String detail, List<String> errors) {
    super(detail);
    this.status = status;
    this.errors = List.copyOf(errors);
  }

  public HttpStatus getStatus() {
    return status;
  }

  public List<String> getErrors() {
    return errors;
  }
}
