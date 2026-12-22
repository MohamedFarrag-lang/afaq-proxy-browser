import { monitorEventLoopDelay, type IntervalHistogram } from "node:perf_hooks";

export interface GatewayMetricsSnapshot {
  readonly status: "ok";
  readonly service: "afaq-gateway";
  readonly uptimeSeconds: number;
  readonly connections: {
    readonly activeWebSockets: number;
    readonly activeUsers: number;
    readonly totalAccepted: number;
    readonly totalRejected: number;
    readonly totalRevoked: number;
  };
  readonly streams: {
    readonly active: number;
    readonly totalOpened: number;
    readonly totalBlocked: number;
    readonly blockedByReason: Record<string, number>;
  };
  readonly traffic: {
    readonly totalBytesIn: number;
    readonly totalBytesOut: number;
  };
  readonly runtime: {
    readonly rssBytes: number;
    readonly heapUsedBytes: number;
    readonly eventLoopP95Ms: number;
    readonly cpuPercent: number;
    readonly cpuUserMs: number;
    readonly cpuSystemMs: number;
  };
  readonly policy: {
    readonly blockedDomainsCount: number;
  };
  readonly timestamp: string;
}

/**
 * Zero-PII operational metrics collector for /internal/metrics.
 * Stores only anonymized counters — never target hostnames, URLs, or IPs.
 */
export class GatewayMetricsCollector {
  private activeWebSockets = 0;
  private activeStreams = 0;
  private totalAccepted = 0;
  private totalRejected = 0;
  private totalRevoked = 0;
  private totalStreamsOpened = 0;
  private totalStreamsBlocked = 0;
  private totalBytesIn = 0;
  private totalBytesOut = 0;
  private readonly blockedByReason = new Map<string, number>();
  private readonly eventLoopMonitor: IntervalHistogram;
  private lastCpuUsage: NodeJS.CpuUsage;
  private lastCpuSampleNs: bigint;

  constructor() {
    this.eventLoopMonitor = monitorEventLoopDelay({ resolution: 20 });
    this.eventLoopMonitor.enable();
    this.lastCpuUsage = process.cpuUsage();
    this.lastCpuSampleNs = process.hrtime.bigint();
  }

  recordConnectionAccepted(): void {
    this.activeWebSockets += 1;
    this.totalAccepted += 1;
  }

  recordConnectionClosed(): void {
    this.activeWebSockets = Math.max(0, this.activeWebSockets - 1);
  }

  recordConnectionRejected(): void {
    this.totalRejected += 1;
  }

  recordConnectionRevoked(): void {
    this.totalRevoked += 1;
  }

  recordStreamOpened(): void {
    this.activeStreams += 1;
    this.totalStreamsOpened += 1;
  }

  recordStreamClosed(): void {
    this.activeStreams = Math.max(0, this.activeStreams - 1);
  }

  recordStreamBlocked(reason: string): void {
    this.totalStreamsBlocked += 1;
    const prev = this.blockedByReason.get(reason) ?? 0;
    this.blockedByReason.set(reason, prev + 1);
  }

  recordBytesIn(bytes: number): void {
    if (bytes > 0) this.totalBytesIn += bytes;
  }

  recordBytesOut(bytes: number): void {
    if (bytes > 0) this.totalBytesOut += bytes;
  }

  snapshot(activeUsers: number, blockedDomainsCount = 0): GatewayMetricsSnapshot {
    const memory = process.memoryUsage();
    const p95Ns = this.eventLoopMonitor.percentile(95);
    const eventLoopP95Ms = Number.isFinite(p95Ns)
      ? Number((p95Ns / 1_000_000).toFixed(2))
      : 0;

    const nowNs = process.hrtime.bigint();
    const elapsedUs = Number(nowNs - this.lastCpuSampleNs) / 1_000;
    const cpuDelta = process.cpuUsage(this.lastCpuUsage);
    const totalCpuUs = cpuDelta.user + cpuDelta.system;
    const cpuPercent =
      elapsedUs > 0
        ? Number(Math.min(100, Math.max(0, (totalCpuUs / elapsedUs) * 100)).toFixed(1))
        : 0;
    const totalCpu = process.cpuUsage();
    this.lastCpuUsage = totalCpu;
    this.lastCpuSampleNs = nowNs;

    return {
      status: "ok",
      service: "afaq-gateway",
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      connections: {
        activeWebSockets: this.activeWebSockets,
        activeUsers,
        totalAccepted: this.totalAccepted,
        totalRejected: this.totalRejected,
        totalRevoked: this.totalRevoked,
      },
      streams: {
        active: this.activeStreams,
        totalOpened: this.totalStreamsOpened,
        totalBlocked: this.totalStreamsBlocked,
        blockedByReason: Object.fromEntries(this.blockedByReason.entries()),
      },
      traffic: {
        totalBytesIn: this.totalBytesIn,
        totalBytesOut: this.totalBytesOut,
      },
      runtime: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        eventLoopP95Ms,
        cpuPercent,
        cpuUserMs: Number((totalCpu.user / 1_000).toFixed(1)),
        cpuSystemMs: Number((totalCpu.system / 1_000).toFixed(1)),
      },
      policy: {
        blockedDomainsCount,
      },
      timestamp: new Date().toISOString(),
    };
  }

  dispose(): void {
    this.eventLoopMonitor.disable();
  }
}
