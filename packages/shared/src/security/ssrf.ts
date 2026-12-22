export const ALLOWED_PROXY_PORTS = [80, 443] as const;

export type IpCheckResult =
  | { readonly allowed: true; readonly family: 4 | 6; readonly normalizedIp: string }
  | { readonly allowed: false; readonly reason: string };

export type HostnameCheckResult =
  | { readonly allowed: true; readonly normalizedHostname: string }
  | { readonly allowed: false; readonly reason: string };

export type PortCheckResult =
  | { readonly allowed: true; readonly port: number }
  | { readonly allowed: false; readonly reason: string };

interface IPv4CidrRule {
  readonly base: number;
  readonly mask: number;
  readonly reason: string;
}

interface IPv6CidrRule {
  readonly base: bigint;
  readonly mask: bigint;
  readonly reason: string;
}

function ipv4OctetsToUint32(a: number, b: number, c: number, d: number): number {
  return (((a << 24) >>> 0) | (b << 16) | (c << 8) | d) >>> 0;
}

function makeIPv4Mask(prefixLength: number): number {
  if (prefixLength === 0) return 0;
  return (0xffffffff << (32 - prefixLength)) >>> 0;
}

function makeIPv4Rule(
  a: number,
  b: number,
  c: number,
  d: number,
  prefixLength: number,
  reason: string,
): IPv4CidrRule {
  const mask = makeIPv4Mask(prefixLength);
  const base = (ipv4OctetsToUint32(a, b, c, d) & mask) >>> 0;
  return { base, mask, reason };
}

/**
 * Exhaustive non-public IPv4 CIDR blocklist covering RFC 1918, Loopback,
 * Link-Local / Cloud Metadata (169.254.169.254), CGNAT (100.64.0.0/10),
 * Multicast, Documentation, Benchmarking, and Reserved ranges.
 */
const BLOCKED_IPV4_RULES: readonly IPv4CidrRule[] = [
  makeIPv4Rule(0, 0, 0, 0, 8, "ipv4_unspecified"),
  makeIPv4Rule(10, 0, 0, 0, 8, "ipv4_private_rfc1918"),
  makeIPv4Rule(100, 64, 0, 0, 10, "ipv4_cgnat_rfc6598"),
  makeIPv4Rule(127, 0, 0, 0, 8, "ipv4_loopback"),
  makeIPv4Rule(169, 254, 0, 0, 16, "ipv4_link_local_or_metadata"),
  makeIPv4Rule(172, 16, 0, 0, 12, "ipv4_private_rfc1918"),
  makeIPv4Rule(192, 0, 0, 0, 24, "ipv4_ietf_protocol"),
  makeIPv4Rule(192, 0, 2, 0, 24, "ipv4_test_net_1"),
  makeIPv4Rule(192, 88, 99, 0, 24, "ipv4_6to4_relay"),
  makeIPv4Rule(192, 168, 0, 0, 16, "ipv4_private_rfc1918"),
  makeIPv4Rule(198, 18, 0, 0, 15, "ipv4_benchmarking"),
  makeIPv4Rule(198, 51, 100, 0, 24, "ipv4_test_net_2"),
  makeIPv4Rule(203, 0, 113, 0, 24, "ipv4_test_net_3"),
  makeIPv4Rule(224, 0, 0, 0, 4, "ipv4_multicast"),
  makeIPv4Rule(240, 0, 0, 0, 4, "ipv4_reserved_or_broadcast"),
];

/**
 * Strictly parses canonical dotted-quad IPv4 (no leading zeros / octal / hex / short form).
 */
export function parseStrictIPv4(input: string): number | null {
  const parts = input.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) {
      return null;
    }
    const value = Number(part);
    if (value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }

  return ipv4OctetsToUint32(
    octets[0]!,
    octets[1]!,
    octets[2]!,
    octets[3]!,
  );
}

function uint32ToIPv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join(".");
}

function parseIPv6Hextets(part: string): number[] | null {
  if (part.length === 0) {
    return [];
  }
  const tokens = part.split(":");
  const hextets: number[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.includes(".")) {
      // Embedded IPv4 must be the final token.
      if (i !== tokens.length - 1) {
        return null;
      }
      const embedded = parseStrictIPv4(token);
      if (embedded === null) {
        return null;
      }
      hextets.push((embedded >>> 16) & 0xffff, embedded & 0xffff);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(token)) {
        return null;
      }
      hextets.push(Number.parseInt(token, 16));
    }
  }

  return hextets;
}

/**
 * Strictly parses an IPv6 address (with optional square brackets and optional
 * embedded IPv4 suffix) into an unsigned 128-bit BigInt. Rejects zone IDs (%).
 */
export function parseStrictIPv6(input: string): bigint | null {
  if (input.includes("%")) {
    return null;
  }

  let raw = input;
  if (raw.startsWith("[") && raw.endsWith("]")) {
    raw = raw.slice(1, -1);
  }
  if (!raw.includes(":")) {
    return null;
  }

  const doubleColonParts = raw.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  let hextets: number[];
  if (doubleColonParts.length === 2) {
    const left = parseIPv6Hextets(doubleColonParts[0]!);
    const right = parseIPv6Hextets(doubleColonParts[1]!);
    if (!left || !right) {
      return null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
      return null;
    }
    hextets = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const parsed = parseIPv6Hextets(raw);
    if (!parsed || parsed.length !== 8) {
      return null;
    }
    hextets = parsed;
  }

  let result = 0n;
  for (const hextet of hextets) {
    result = (result << 16n) | BigInt(hextet);
  }
  return result;
}

function makeIPv6Mask(prefixLength: number): bigint {
  if (prefixLength === 0) return 0n;
  const allOnes = (1n << 128n) - 1n;
  return (allOnes << BigInt(128 - prefixLength)) & allOnes;
}

function makeIPv6Rule(
  cidrAddress: string,
  prefixLength: number,
  reason: string,
): IPv6CidrRule {
  const parsed = parseStrictIPv6(cidrAddress);
  if (parsed === null) {
    throw new Error(`Invalid static IPv6 CIDR base: ${cidrAddress}`);
  }
  const mask = makeIPv6Mask(prefixLength);
  return { base: parsed & mask, mask, reason };
}

const IPV4_MAPPED_PREFIX_BASE = parseStrictIPv6("::ffff:0:0")!;
const IPV4_MAPPED_PREFIX_MASK = makeIPv6Mask(96);

const BLOCKED_IPV6_RULES: readonly IPv6CidrRule[] = [
  makeIPv6Rule("::", 128, "ipv6_unspecified"),
  makeIPv6Rule("::1", 128, "ipv6_loopback"),
  makeIPv6Rule("::", 96, "ipv6_ipv4_compatible_deprecated"),
  makeIPv6Rule("64:ff9b::", 96, "ipv6_nat64_well_known"),
  makeIPv6Rule("64:ff9b:1::", 48, "ipv6_nat64_local"),
  makeIPv6Rule("100::", 64, "ipv6_discard_only"),
  makeIPv6Rule("2001::", 32, "ipv6_teredo"),
  makeIPv6Rule("2001:db8::", 32, "ipv6_documentation"),
  makeIPv6Rule("2002::", 16, "ipv6_6to4"),
  makeIPv6Rule("fc00::", 7, "ipv6_unique_local"),
  makeIPv6Rule("fe80::", 10, "ipv6_link_local"),
  makeIPv6Rule("fec0::", 10, "ipv6_site_local_deprecated"),
  makeIPv6Rule("ff00::", 8, "ipv6_multicast"),
];

function formatCanonicalIPv6(value: bigint): string {
  const groups: string[] = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(Number((value >> shift) & 0xffffn).toString(16));
  }
  return groups.join(":");
}

function checkIPv4Uint32(ipv4: number): IpCheckResult {
  for (const rule of BLOCKED_IPV4_RULES) {
    if (((ipv4 & rule.mask) >>> 0) === rule.base) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return {
    allowed: true,
    family: 4,
    normalizedIp: uint32ToIPv4(ipv4),
  };
}

/**
 * Validates that an IP address (IPv4 or IPv6) is globally routable public space.
 * Explicitly decodes and blocks IPv4-mapped IPv6 addresses (::ffff:0:0/96) as well
 * as private, loopback, CGNAT, link-local, metadata, and transitional prefixes.
 */
export function validatePublicIp(rawIp: string): IpCheckResult {
  const trimmed = rawIp.trim();
  if (trimmed.length === 0) {
    return { allowed: false, reason: "empty_ip" };
  }

  const ipv4 = parseStrictIPv4(trimmed);
  if (ipv4 !== null) {
    return checkIPv4Uint32(ipv4);
  }

  const ipv6 = parseStrictIPv6(trimmed);
  if (ipv6 !== null) {
    // Reject all IPv4-mapped IPv6 addresses, reporting inner IPv4 classification when blocked.
    if ((ipv6 & IPV4_MAPPED_PREFIX_MASK) === IPV4_MAPPED_PREFIX_BASE) {
      const embeddedIPv4 = Number(ipv6 & 0xffffffffn) >>> 0;
      const innerResult = checkIPv4Uint32(embeddedIPv4);
      if (!innerResult.allowed) {
        return {
          allowed: false,
          reason: `ipv4_mapped_${innerResult.reason}`,
        };
      }
      return { allowed: false, reason: "ipv4_mapped_ipv6_disallowed" };
    }

    for (const rule of BLOCKED_IPV6_RULES) {
      if ((ipv6 & rule.mask) === rule.base) {
        return { allowed: false, reason: rule.reason };
      }
    }

    return {
      allowed: true,
      family: 6,
      normalizedIp: formatCanonicalIPv6(ipv6),
    };
  }

  return { allowed: false, reason: "invalid_ip_format" };
}

/**
 * Validates that a target port is explicitly allowed for outbound web proxying.
 */
export function validateProxyPort(
  port: number,
  allowedPorts: readonly number[] = ALLOWED_PROXY_PORTS,
): PortCheckResult {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { allowed: false, reason: "invalid_port_range" };
  }
  if (!allowedPorts.includes(port)) {
    return { allowed: false, reason: "port_not_allowed" };
  }
  return { allowed: true, port };
}

const RESERVED_INTERNAL_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "broadcasthost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

const RESERVED_INTERNAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".lan",
  ".corp",
  ".intranet",
] as const;

function looksLikeNumericOrObfuscatedIp(hostname: string): boolean {
  if (parseStrictIPv4(hostname) !== null) return true;
  if (parseStrictIPv6(hostname) !== null) return true;

  // Reject hex/octal/decimal single-label or dotted IP obfuscations like 2130706433, 0x7f000001, 0177.0.0.1, 127.1
  const labels = hostname.split(".");
  if (labels.every((label) => /^(0x[0-9a-f]+|0[0-7]+|[0-9]+)$/i.test(label))) {
    return true;
  }

  return false;
}

/**
 * Validates an outbound proxy target hostname (enforcing allow_direct_ip = false,
 * RFC 1123 syntax, reserved internal domains, and optional admin denylist).
 */
export function validateProxyHostname(
  rawHostname: string,
  blockedDomains: readonly string[] = [],
): HostnameCheckResult {
  const trimmed = rawHostname.trim().toLowerCase();
  if (trimmed.length === 0) {
    return { allowed: false, reason: "empty_hostname" };
  }

  // Strip a single trailing FQDN dot if present.
  const normalized = trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;

  if (normalized.length === 0 || normalized.length > 253) {
    return { allowed: false, reason: "invalid_hostname_length" };
  }

  if (normalized.includes(":") || normalized.startsWith("[") || normalized.endsWith("]")) {
    return { allowed: false, reason: "direct_ip_disallowed" };
  }

  if (looksLikeNumericOrObfuscatedIp(normalized)) {
    return { allowed: false, reason: "direct_ip_disallowed" };
  }

  if (RESERVED_INTERNAL_HOSTNAMES.has(normalized)) {
    return { allowed: false, reason: "reserved_internal_hostname" };
  }

  for (const suffix of RESERVED_INTERNAL_SUFFIXES) {
    if (normalized.endsWith(suffix)) {
      return { allowed: false, reason: "reserved_internal_domain" };
    }
  }

  const labels = normalized.split(".");
  if (labels.length < 2) {
    return { allowed: false, reason: "single_label_hostname_disallowed" };
  }

  for (const label of labels) {
    if (label.length === 0 || label.length > 63) {
      return { allowed: false, reason: "invalid_hostname_label" };
    }
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      return { allowed: false, reason: "invalid_hostname_characters" };
    }
  }

  // Top-level label cannot be all numeric.
  const tld = labels[labels.length - 1]!;
  if (/^[0-9]+$/.test(tld)) {
    return { allowed: false, reason: "numeric_tld_disallowed" };
  }

  for (const rawBlocked of blockedDomains) {
    const blocked = rawBlocked.trim().toLowerCase().replace(/\.$/, "");
    if (!blocked) continue;
    if (normalized === blocked || normalized.endsWith(`.${blocked}`)) {
      return { allowed: false, reason: "hostname_blocked_by_policy" };
    }
  }

  return { allowed: true, normalizedHostname: normalized };
}
