package com.ctcsalarycalculator.api.config;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.info.Info;
import io.swagger.v3.oas.annotations.info.License;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@OpenAPIDefinition(
    info =
        @Info(
            title = "CTC Salary Calculator API",
            version = "v1",
            description =
                """
                In-hand salary, income tax under both regimes, PF, ESI, gratuity and professional \
                tax for every Indian state, for Tax Year 2026-27: the same engine as \
                [ctcsalarycalculator.com](https://ctcsalarycalculator.com), ported to Java and \
                checked against the website's TypeScript engine on 10,000 random salaries in every \
                build.

                **Getting started:** create a key with `POST /api/v1/keys`, exchange it for an \
                access token with `POST /api/v1/auth/token`, then click **Authorize** and paste \
                the token. Tax rules and shared calculations need no token. Estimates only, not \
                tax advice.
                """,
            license = @License(name = "MIT")))
@SecurityScheme(
    name = OpenApiConfig.BEARER,
    type = SecuritySchemeType.HTTP,
    scheme = "bearer",
    bearerFormat = "JWT")
public class OpenApiConfig {
  public static final String BEARER = "bearerAuth";
}
