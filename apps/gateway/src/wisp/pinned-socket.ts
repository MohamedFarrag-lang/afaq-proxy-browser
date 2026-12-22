import { Socket } from "node:net";
import type { server as wispServer } from "@mercuryworkshop/wisp-js/server";

export interface PinnedTcpSocketCallbacks {
  readonly connectTimeoutMs: number;
  readonly onBytes: (direction: "in" | "out", byteLength: number) => boolean;
  readonly onQuotaExceeded: () => void;
}

/**
 * IP-pinned Node TCP socket implementing the @mercuryworkshop/wisp-js socket
 * contract. Connects strictly to a pre-validated IP address + address family
 * so Node never performs a second DNS lookup (eliminating DNS rebinding TOCTOU).
 */
export class PinnedTcpSocket implements wispServer.WispSocketLike {
  readonly hostname: string;
  readonly port: number;
  private family: 4 | 6;
  private readonly callbacks: PinnedTcpSocketCallbacks;

  private socket: Socket | null = null;
  private connected = false;
  private closed = false;
  private paused = false;
  private readonly queue: Buffer[] = [];
  private readonly waiters: Array<(chunk: Buffer | null) => void> = [];
  private readonly maxQueueSize = 128;

  constructor(
    hostname: string,
    port: number,
    family: 4 | 6,
    callbacks: PinnedTcpSocketCallbacks,
  ) {
    this.hostname = hostname;
    this.port = port;
    this.family = family;
    this.callbacks = callbacks;
  }

  setResolvedFamily(family: 4 | 6): void {
    this.family = family;
  }

  async connect(pinnedIp?: string | null): Promise<void> {
    if (!pinnedIp) {
      throw new Error("Pinned IP address is required for outbound TCP connect");
    }

    await new Promise<void>((resolve, reject) => {
      const socket = new Socket();
      this.socket = socket;
      socket.setNoDelay(true);
      socket.setTimeout(this.callbacks.connectTimeoutMs);

      const onTimeout = () => {
        socket.destroy(new Error("connect_timeout"));
      };

      socket.once("timeout", onTimeout);

      socket.once("connect", () => {
        socket.removeListener("timeout", onTimeout);
        socket.setTimeout(0);
        this.connected = true;
        resolve();
      });

      socket.on("data", (chunk: Buffer) => {
        const withinQuota = this.callbacks.onBytes("in", chunk.byteLength);
        if (!withinQuota) {
          this.callbacks.onQuotaExceeded();
          this.close();
          return;
        }
        this.enqueue(chunk);
      });

      socket.once("error", (err) => {
        if (!this.connected) {
          reject(err);
        }
        this.finishQueue();
      });

      socket.once("close", (hadError) => {
        this.socket = null;
        if (!this.connected && hadError) {
          reject(new Error("tcp_connect_failed"));
        }
        this.finishQueue();
      });

      socket.once("end", () => {
        this.finishQueue();
      });

      // Connect directly to the validated pinned IP + family — zero DNS lookup!
      socket.connect({
        host: pinnedIp,
        port: this.port,
        family: this.family,
      });
    });
  }

  async recv(): Promise<Buffer | null> {
    if (this.queue.length > 0) {
      return this.queue.shift() ?? null;
    }
    if (this.closed) {
      return null;
    }
    return new Promise<Buffer | null>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  async send(data: Uint8Array | Buffer): Promise<void> {
    const sock = this.socket;
    if (!sock || sock.destroyed || this.closed) {
      throw new Error("socket_closed");
    }

    const withinQuota = this.callbacks.onBytes("out", data.byteLength);
    if (!withinQuota) {
      this.callbacks.onQuotaExceeded();
      this.close();
      throw new Error("bandwidth_quota_exceeded");
    }

    await new Promise<void>((resolve, reject) => {
      sock.write(data, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  close(): void {
    this.finishQueue();
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  pause(): void {
    if (this.socket && this.queue.length >= this.maxQueueSize) {
      this.socket.pause();
      this.paused = true;
    }
  }

  resume(): void {
    if (this.socket && this.paused) {
      this.socket.resume();
      this.paused = false;
    }
  }

  private enqueue(chunk: Buffer): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(chunk);
      return;
    }
    this.queue.push(chunk);
  }

  private finishQueue(): void {
    if (this.closed) return;
    this.closed = true;
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      waiter?.(null);
    }
  }
}
