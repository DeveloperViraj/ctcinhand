package com.ctcsalarycalculator.engine;

import java.util.List;

/**
 * Every value the website's city field can hold (src/lib/city-options.ts CITY_VALUES): the eight
 * 50% HRA cities, other big job cities, and "Other" for anywhere else. Only the eight in {@link
 * Hra#FIFTY_PERCENT_CITIES} change the HRA limit, and Chennai also selects its own professional
 * tax; the rest calculate like "Other". The differential test checks this list against the site's.
 */
public final class Cities {
  private Cities() {}

  public static final String ELSEWHERE = "Other";

  public static final List<String> KNOWN =
      List.of(
          "Ahmedabad",
          "Bengaluru",
          "Chennai",
          "Delhi",
          "Hyderabad",
          "Kolkata",
          "Mumbai",
          "Pune",
          "Gurugram",
          "Faridabad",
          "Noida",
          "Ghaziabad",
          "Lucknow",
          "Chandigarh",
          "Mohali",
          "Ludhiana",
          "Jaipur",
          "Indore",
          "Bhopal",
          "Nagpur",
          "Nashik",
          "Surat",
          "Vadodara",
          "Mysuru",
          "Mangaluru",
          "Coimbatore",
          "Kochi",
          "Thiruvananthapuram",
          "Visakhapatnam",
          "Vijayawada",
          "Bhubaneswar",
          "Patna",
          "Ranchi",
          "Guwahati",
          "Dehradun",
          ELSEWHERE);

  public static boolean isKnown(String city) {
    return KNOWN.contains(city);
  }
}
