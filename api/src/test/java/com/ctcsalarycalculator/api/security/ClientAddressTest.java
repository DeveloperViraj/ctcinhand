package com.ctcsalarycalculator.api.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

class ClientAddressTest {

  private static MockHttpServletRequest request(String remote, String cfConnectingIp) {
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr(remote);
    if (cfConnectingIp != null) {
      request.addHeader("CF-Connecting-IP", cfConnectingIp);
    }
    return request;
  }

  @ParameterizedTest
  @ValueSource(strings = {"104.16.1.1", "162.158.10.20", "172.70.1.1", "2606:4700::6810:84e5"})
  void believesTheHeaderOnRequestsFromCloudflare(String cloudflare) {
    assertThat(ClientAddress.of(request(cloudflare, "49.36.1.2"), true)).isEqualTo("49.36.1.2");
  }

  @Test
  void ignoresTheHeaderFromAnyoneElse() {
    // Someone calling the server's own address directly, pretending to be another visitor.
    assertThat(ClientAddress.of(request("13.239.52.1", "49.36.1.2"), true))
        .isEqualTo("13.239.52.1");
  }

  @Test
  void ignoresTheHeaderWhenTurnedOff() {
    assertThat(ClientAddress.of(request("104.16.1.1", "49.36.1.2"), false))
        .isEqualTo("104.16.1.1");
  }

  @Test
  void fallsBackToTheConnectionWithoutAHeader() {
    assertThat(ClientAddress.of(request("104.16.1.1", null), true)).isEqualTo("104.16.1.1");
    assertThat(ClientAddress.of(request("104.16.1.1", " "), true)).isEqualTo("104.16.1.1");
  }

  @Test
  void knowsCloudflaresRanges() {
    assertThat(ClientAddress.isCloudflare("198.41.200.1")).isTrue();
    assertThat(ClientAddress.isCloudflare("8.8.8.8")).isFalse();
    assertThat(ClientAddress.isCloudflare("2001:db8::1")).isFalse();
  }
}
