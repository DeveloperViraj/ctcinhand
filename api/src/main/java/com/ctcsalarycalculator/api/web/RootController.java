package com.ctcsalarycalculator.api.web;

import io.swagger.v3.oas.annotations.Hidden;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** The API's home page is its documentation. */
@Hidden
@Controller
public class RootController {

  @GetMapping("/")
  public String root() {
    return "redirect:/docs";
  }
}
