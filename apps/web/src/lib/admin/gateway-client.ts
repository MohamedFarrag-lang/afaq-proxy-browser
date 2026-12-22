import {
  GatewayMetricsSnapshotSchema,
  type GatewayMetricsPayload,
} from "@afaq/shared";

function resolveGatewayInternalBaseUrl(): string {
  const raw =
    process.env.GATEWAY_INTERNAL_URL?.trim() ||
    process.env.GATEWAY_PUBLIC_URL?.trim() ||
    process.env.NEXT_PUBLIC_GATEWAY_URL?.trim() ||
    "http://127.0.0.1:4000";

  return raw
    .replace(/^wss:\/\//i, "https://")
    .replace(/^ws:\/\//i, "http://")
    .replace(/\/+$/, "");
}

function resolveInternalKey(): string | null {
  const key = process.env.GATEWAY_INTERNAL_KEY?.trim();
  if (!key || key.length < 16) return null;
  return key;
}

function resolveGatewayTimeoutMs(): number {
  const parsed = Number(process.env.GATEWAY_HTTP_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 1_000 && parsed <= 30_000) {
    return Math.floor(parsed);
  }
  return 12_000;
}

export type GatewayMetricsFetchResult =
  | {
      readonly reachable: true;
      readonly probeLatencyMs: number;
      readonly metrics: GatewayMetricsPayload;
    }
  | {
      readonly reachable: false;
      readonly probeLatencyMs: number | null;
      readonly error: string;
    };

export async function fetchGatewayMetrics(): Promise<GatewayMetricsFetchResult> {
  const internalKey = resolveInternalKey();
  if (!internalKey) {
    return {
      reachable: false,
      probeLatencyMs: null,
      error: "gateway_internal_key_unconfigured",
    };
  }

  const baseUrl = resolveGatewayInternalBaseUrl();
  const startedAt = performance.now();

  try {
    const response = await fetch(`${baseUrl}/internal/metrics`, {
      method: "GET",
      headers: {
        "x-gateway-internal-key": internalKey,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(resolveGatewayTimeoutMs()),
    });

    const probeLatencyMs = Number((performance.now() - startedAt).toFixed(1));
    if (!response.ok) {
      return {
        reachable: false,
        probeLatencyMs,
        error: `gateway_http_${response.status}`,
      };
    }

    const parsed = GatewayMetricsSnapshotSchema.safeParse(await response.json());
    if (!parsed.success) {
      return {
        reachable: false,
        probeLatencyMs,
        error: "gateway_invalid_metrics_payload",
      };
    }

    return {
      reachable: true,
      probeLatencyMs,
      metrics: parsed.data,
    };
  } catch (err) {
    return {
      reachable: false,
      probeLatencyMs: null,
      error: err instanceof Error ? err.name : "gateway_unreachable",
    };
  }
}

export interface GatewaySyncResult {
  readonly synced: boolean;
  readonly terminatedSessions?: number;
  readonly blockedDomainsCount?: number;
  readonly error?: string;
}

export async function revokeUserOnGateway(
  userId: string,
  mode: "ban" | "sessions_only",
  reason: string,
): Promise<GatewaySyncResult> {
  const internalKey = resolveInternalKey();
  if (!internalKey) {
    return { synced: false, error: "gateway_internal_key_unconfigured" };
  }

  const baseUrl = resolveGatewayInternalBaseUrl();
  try {
    const response = await fetch(`${baseUrl}/internal/revoke`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-gateway-internal-key": internalKey,
      },
      body: JSON.stringify({ userId, mode, reason }),
      cache: "no-store",
      signal: AbortSignal.timeout(resolveGatewayTimeoutMs()),
    });

    if (!response.ok) {
      return { synced: false, error: `gateway_http_${response.status}` };
    }

    const body = (await response.json()) as { terminatedSessions?: number };
    return {
      synced: true,
      terminatedSessions: body.terminatedSessions ?? 0,
    };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.name : "gateway_unreachable",
    };
  }
}

export async function syncPoliciesToGateway(payload: {
  readonly blockedDomains?: readonly string[];
  readonly unrevokeUserId?: string;
}): Promise<GatewaySyncResult> {
  const internalKey = resolveInternalKey();
  if (!internalKey) {
    return { synced: false, error: "gateway_internal_key_unconfigured" };
  }

  const baseUrl = resolveGatewayInternalBaseUrl();
  try {
    const response = await fetch(`${baseUrl}/internal/policies`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-gateway-internal-key": internalKey,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(resolveGatewayTimeoutMs()),
    });

    if (!response.ok) {
      return { synced: false, error: `gateway_http_${response.status}` };
    }

    const body = (await response.json()) as { blockedDomainsCount?: number };
    return {
      synced: true,
      blockedDomainsCount: body.blockedDomainsCount,
    };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.name : "gateway_unreachable",
    };
  }
}
