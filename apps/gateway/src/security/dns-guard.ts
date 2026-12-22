import { lookup } from "node:dns/promises";
import {
  validateProxyHostname,
  validateProxyPort,
  validatePublicIp,
} from "@afaq/shared";

export interface DnsResolvedAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

export type DnsResolverFn = (
  hostname: string,
) => Promise<readonly DnsResolvedAddress[]>;

export interface IsolatedLoopbackTestTarget {
  readonly hostname: string;
  readonly port: number;
  readonly ip: string;
  readonly family: 4 | 6;
  readonly delayMs?: number;
}

export interface OutboundTargetPolicy {
  readonly allowedPorts: readonly number[];
  readonly getBlockedDomains: () => readonly string[];
  readonly dnsResolver?: DnsResolverFn;
  /**
   * Programmatic-only hook for isolated automated integration tests.
   * Never populated from environment variables or client input.
   */
  readonly isolatedTestTargets?: readonly IsolatedLoopbackTestTarget[];
}

export type OutboundTargetResolution =
  | {
      readonly allowed: true;
      readonly pinnedIp: string;
      readonly family: 4 | 6;
      readonly port: number;
    }
  | {
      readonly allowed: false;
      readonly reason: string;
      readonly category: "port" | "hostname" | "dns" | "ip";
    };

async function defaultSystemDnsResolver(
  hostname: string,
): Promise<readonly DnsResolvedAddress[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({
    address: record.address,
    family: record.family === 6 ? 6 : 4,
  }));
}

/**
 * Validates outbound port and hostname BEFORE performing DNS resolution, then
 * validates ALL returned DNS A/AAAA records and returns a single pinned IP
 * address for direct TCP connect() to eliminate DNS rebinding (TOCTOU) attacks.
 */
export async function resolveAndPinOutboundTarget(
  rawHostname: string,
  port: number,
  policy: OutboundTargetPolicy,
): Promise<OutboundTargetResolution> {
  const normalizedRaw = rawHostname.trim().toLowerCase().replace(/\.$/, "");

  // Isolated test-only loopback override (never reachable via env or client).
  if (policy.isolatedTestTargets && policy.isolatedTestTargets.length > 0) {
    const matched = policy.isolatedTestTargets.find(
      (target) =>
        target.hostname.toLowerCase() === normalizedRaw && target.port === port,
    );
    if (matched) {
      if (matched.delayMs && matched.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, matched.delayMs));
      }
      return {
        allowed: true,
        pinnedIp: matched.ip,
        family: matched.family,
        port: matched.port,
      };
    }
  }

  // 1. Port allowlist check BEFORE any DNS resolution.
  const portCheck = validateProxyPort(port, policy.allowedPorts);
  if (!portCheck.allowed) {
    return { allowed: false, reason: portCheck.reason, category: "port" };
  }

  // 2. Hostname, direct-IP, obfuscated-IP, reserved-TLD, and policy denylist check.
  const hostnameCheck = validateProxyHostname(
    rawHostname,
    policy.getBlockedDomains(),
  );
  if (!hostnameCheck.allowed) {
    return {
      allowed: false,
      reason: hostnameCheck.reason,
      category: "hostname",
    };
  }

  // 3. Resolve ALL A/AAAA records once.
  const resolver = policy.dnsResolver ?? defaultSystemDnsResolver;
  let records: readonly DnsResolvedAddress[];
  try {
    records = await resolver(hostnameCheck.normalizedHostname);
  } catch {
    return {
      allowed: false,
      reason: "dns_resolution_failed",
      category: "dns",
    };
  }

  if (records.length === 0) {
    return {
      allowed: false,
      reason: "dns_no_records",
      category: "dns",
    };
  }

  // 4. Validate EVERY resolved address (reject entire host if ANY record is non-public).
  // Prefer a validated public IPv4 address when both v4 and v6 exist so hosts on IPv4-only
  // networks never hang on unreachable AAAA routes.
  let pinnedV4: { ip: string; family: 4 } | null = null;
  let pinnedV6: { ip: string; family: 6 } | null = null;
  for (const record of records) {
    const ipCheck = validatePublicIp(record.address);
    if (!ipCheck.allowed) {
      return {
        allowed: false,
        reason: ipCheck.reason,
        category: "ip",
      };
    }
    if (ipCheck.family === 4 && !pinnedV4) {
      pinnedV4 = { ip: ipCheck.normalizedIp, family: 4 };
    } else if (ipCheck.family === 6 && !pinnedV6) {
      pinnedV6 = { ip: ipCheck.normalizedIp, family: 6 };
    }
  }

  const pinned = pinnedV4 ?? pinnedV6;

  if (!pinned) {
    return {
      allowed: false,
      reason: "dns_no_valid_public_ip",
      category: "ip",
    };
  }

  return {
    allowed: true,
    pinnedIp: pinned.ip,
    family: pinned.family,
    port: portCheck.port,
  };
}
