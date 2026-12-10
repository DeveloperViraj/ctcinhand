package com.ctcsalarycalculator.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** The ctcsalarycalculator.com tax engine as a REST API. Docs at /docs. */
@SpringBootApplication
public class CtcApiApplication {

  public static void main(String[] args) {
    SpringApplication.run(CtcApiApplication.class, args);
  }
}
