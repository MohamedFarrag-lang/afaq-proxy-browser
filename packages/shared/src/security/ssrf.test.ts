import { describe, expect, it } from "vitest";
import {
  validateProxyHostname,
  validateProxyPort,
  validatePublicIp,
} from "./ssrf.js";

describe("SSRF IP & CIDR Validator", () => {
  it("blocks every private, loopback, CGNAT, link-local, metadata, multicast, and reserved IPv4 address", () => {
    const blockedIPv4Cases: ReadonlyArray<readonly [string, string]> = [
      ["0.0.0.0", "ipv4_unspecified"],
      ["0.12.34.56", "ipv4_unspecified"],
      ["10.0.0.1", "ipv4_private_rfc1918"],
      ["10.255.255.254", "ipv4_private_rfc1918"],
      ["100.64.0.1", "ipv4_cgnat_rfc6598"],
      ["100.127.255.254", "ipv4_cgnat_rfc6598"],
      ["127.0.0.1", "ipv4_loopback"],
      ["127.255.255.254", "ipv4_loopback"],
      ["169.254.169.254", "ipv4_link_local_or_metadata"],
      ["169.254.0.1", "ipv4_link_local_or_metadata"],
      ["172.16.0.1", "ipv4_private_rfc1918"],
      ["172.31.255.254", "ipv4_private_rfc1918"],
      ["192.0.0.1", "ipv4_ietf_protocol"],
      ["192.0.2.1", "ipv4_test_net_1"],
      ["192.88.99.1", "ipv4_6to4_relay"],
      ["192.168.0.1", "ipv4_private_rfc1918"],
      ["192.168.255.254", "ipv4_private_rfc1918"],
      ["198.18.0.1", "ipv4_benchmarking"],
      ["198.19.255.254", "ipv4_benchmarking"],
      ["198.51.100.1", "ipv4_test_net_2"],
      ["203.0.113.1", "ipv4_test_net_3"],
      ["224.0.0.1", "ipv4_multicast"],
      ["239.255.255.250", "ipv4_multicast"],
      ["240.0.0.1", "ipv4_reserved_or_broadcast"],
      ["255.255.255.255", "ipv4_reserved_or_broadcast"],
    ];

    for (const [ip, expectedReason] of blockedIPv4Cases) {
      const result = validatePublicIp(ip);
      expect(result.allowed, `Expected ${ip} to be blocked`).toBe(false);
      if (!result.allowed) {
        expect(result.reason).toBe(expectedReason);
      }
    }
  });

  it("allows genuinely public IPv4 addresses including boundary neighbors", () => {
    const publicIPv4Cases = [
      "1.1.1.1",
      "8.8.8.8",
      "9.255.255.255",
      "11.0.0.1",
      "100.63.255.255",
      "100.128.0.1",
      "172.15.255.255",
      "172.32.0.1",
      "192.167.255.255",
      "192.169.0.1",
      "93.184.216.34",
    ];

    for (const ip of publicIPv4Cases) {
      const result = validatePublicIp(ip);
      expect(result.allowed, `Expected ${ip} to be allowed`).toBe(true);
      if (result.allowed) {
        expect(result.family).toBe(4);
        expect(result.normalizedIp).toBe(ip);
      }
    }
  });

  it("blocks private, loopback, link-local, NAT64, 6to4, Teredo, multicast, and IPv4-mapped IPv6 addresses", () => {
    const blockedIPv6Cases = [
      "::",
      "::1",
      "[::1]",
      "::127.0.0.1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "::ffff:10.0.0.1",
      "::ffff:192.168.1.1",
      "::ffff:100.64.0.1",
      "::ffff:8.8.8.8",
      "64:ff9b::169.254.169.254",
      "64:ff9b:1::1",
      "100::1",
      "2001::1",
      "2001:db8::1",
      "2002:7f00:0001::1",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "fe80::1%eth0",
      "fec0::1",
      "ff02::1",
    ];

    for (const ip of blockedIPv6Cases) {
      const result = validatePublicIp(ip);
      expect(result.allowed, `Expected IPv6 ${ip} to be blocked`).toBe(false);
    }
  });

  it("allows genuinely public IPv6 addresses", () => {
    const publicIPv6Cases = [
      "2606:4700:4700::1111",
      "2001:4860:4860::8888",
      "2606:2800:220:1:248:1893:25c8:1946",
    ];

    for (const ip of publicIPv6Cases) {
      const result = validatePublicIp(ip);
      expect(result.allowed, `Expected IPv6 ${ip} to be allowed`).toBe(true);
      if (result.allowed) {
        expect(result.family).toBe(6);
      }
    }
  });

  it("rejects malformed and obfuscated IP strings", () => {
    for (const bad of ["", "0177.0.0.1", "0x7f000001", "2130706433", "127.1", "999.1.1.1", "not-an-ip"]) {
      expect(validatePublicIp(bad).allowed).toBe(false);
    }
  });
});

describe("Proxy Port Allowlist & Hostname Validator", () => {
  it("allows only ports 80 and 443 by default and blocks sensitive service ports", () => {
    expect(validateProxyPort(80)).toEqual({ allowed: true, port: 80 });
    expect(validateProxyPort(443)).toEqual({ allowed: true, port: 443 });

    for (const blockedPort of [0, -1, 22, 25, 53, 8080, 3306, 3389, 5432, 6379, 2375, 65536, 443.5]) {
      expect(validateProxyPort(blockedPort).allowed).toBe(false);
    }
  });

  it("rejects raw IPs, obfuscated numeric IPs, localhost, internal TLDs, and denylisted domains", () => {
    const blockedHosts = [
      "",
      "localhost",
      "sub.localhost",
      "service.internal",
      "metadata.google.internal",
      "printer.local",
      "router.home.arpa",
      "db.lan",
      "127.0.0.1",
      "169.254.169.254",
      "8.8.8.8",
      "[::1]",
      "::1",
      "2130706433",
      "0x7f000001",
      "0177.0.0.1",
      "127.1",
      "intranet",
      "bad_host.example.com",
      "-leading.example.com",
      "evil.example.com",
      "sub.evil.example.com",
    ];

    for (const host of blockedHosts) {
      const result = validateProxyHostname(host, ["evil.example.com"]);
      expect(result.allowed, `Expected hostname "${host}" to be blocked`).toBe(false);
    }

    expect(validateProxyHostname("Example.COM.", ["evil.example.com"])).toEqual({
      allowed: true,
      normalizedHostname: "example.com",
    });
    expect(validateProxyHostname("www.youtube.com")).toEqual({
      allowed: true,
      normalizedHostname: "www.youtube.com",
    });
  });
});
