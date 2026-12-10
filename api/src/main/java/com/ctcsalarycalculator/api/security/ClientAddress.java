package com.ctcsalarycalculator.api.security;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.security.web.util.matcher.IpAddressMatcher;

/**
 * The caller's IP address, for per-address rate limits. Behind Cloudflare every request arrives from
 * a Cloudflare address, with the visitor's own in CF-Connecting-IP. That header is believed only
 * when the request really comes from one of Cloudflare's published ranges, so a client calling the
 * server directly cannot pose as someone else.
 */
final class ClientAddress {
  private ClientAddress() {}

  /** https://www.cloudflare.com/ips/ (checked 10 December 2026). */
  static final List<String> CLOUDFLARE_RANGES =
      List.of(
          "173.245.48.0/20",
          "103.21.244.0/22",
          "103.22.200.0/22",
          "103.31.4.0/22",
          "141.101.64.0/18",
          "108.162.192.0/18",
          "190.93.240.0/20",
          "188.114.96.0/20",
          "197.234.240.0/22",
          "198.41.128.0/17",
          "162.158.0.0/15",
          "104.16.0.0/13",
          "104.24.0.0/14",
          "172.64.0.0/13",
          "131.0.72.0/22",
          "2400:cb00::/32",
          "2606:4700::/32",
          "2803:f800::/32",
          "2405:b500::/32",
          "2405:8100::/32",
          "2a06:98c0::/29",
          "2c0f:f248::/32");

  private static final List<IpAddressMatcher> CLOUDFLARE =
      CLOUDFLARE_RANGES.stream().map(IpAddressMatcher::new).toList();

  static String of(HttpServletRequest request, boolean trustCloudflare) {
    String remote = request.getRemoteAddr();
    String forwarded = request.getHeader("CF-Connecting-IP");
    if (trustCloudflare && forwarded != null && !forwarded.isBlank() && isCloudflare(remote)) {
      return forwarded.trim();
    }
    return remote;
  }

  static boolean isCloudflare(String address) {
    try {
      return CLOUDFLARE.stream().anyMatch(range -> range.matches(address));
    } catch (IllegalArgumentException notAnIpAddress) {
      return false;
    }
  }
}
