package com.ctcsalarycalculator.engine;

import java.util.Arrays;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Parses the lower-case codes the website uses ("new", "fixed-term") back into enum constants. */
final class Codes {
  private Codes() {}

  static <E extends Enum<E>> E parse(Class<E> type, String value, Function<E, String> code) {
    for (E constant : type.getEnumConstants()) {
      if (code.apply(constant).equals(value)) {
        return constant;
      }
    }
    String allowed =
        Arrays.stream(type.getEnumConstants()).map(code).collect(Collectors.joining(", "));
    throw new IllegalArgumentException(
        "Unknown " + type.getSimpleName() + " '" + value + "'. Use one of: " + allowed);
  }
}
