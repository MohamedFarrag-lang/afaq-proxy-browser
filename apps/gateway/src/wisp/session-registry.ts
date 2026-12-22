import type { WispTicketLimits } from "@afaq/shared";

export interface ManagedWispSession {
  readonly connId: string;
  readonly userId: string;
  readonly jti: string;
  readonly limits: WispTicketLimits;
  readonly getActiveStreamCount: () => number;
  readonly terminate: (reason: string) => Promise<void>;
}

interface DailyByteRecord {
  day: string;
  bytes: number;
}

function getCurrentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Tracks active per-user WebSocket connections, aggregate concurrent streams,
 * daily bandwidth quotas, and instant live revocations.
 */
export class WispSessionRegistry {
  private readonly sessionsByUser = new Map<string, Set<ManagedWispSession>>();
  private readonly revokedUsers = new Set<string>();
  private readonly userRevokedBeforeSec = new Map<
    string,
    { readonly cutoffSec: number; readonly expiresAtMs: number }
  >();
  private readonly revokedTickets = new Map<string, number>();
  private readonly dailyBytesByUser = new Map<string, DailyByteRecord>();

  isUserRevoked(userId: string): boolean {
    return this.revokedUsers.has(userId);
  }

  isTicketIssuedBeforeRevocation(userId: string, issuedAtSec: number): boolean {
    const record = this.userRevokedBeforeSec.get(userId);
    if (!record) return false;
    if (Date.now() > record.expiresAtMs) {
      this.userRevokedBeforeSec.delete(userId);
      return false;
    }
    return issuedAtSec <= record.cutoffSec;
  }

  isTicketRevoked(jti: string): boolean {
    const expiresAtMs = this.revokedTickets.get(jti);
    if (expiresAtMs === undefined) return false;
    if (Date.now() > expiresAtMs) {
      this.revokedTickets.delete(jti);
      return false;
    }
    return true;
  }

  canOpenWebSocket(userId: string, maxConcurrentWs: number): boolean {
    if (this.revokedUsers.has(userId)) {
      return false;
    }
    const active = this.sessionsByUser.get(userId)?.size ?? 0;
    return active < maxConcurrentWs;
  }

  register(session: ManagedWispSession): void {
    let userSet = this.sessionsByUser.get(session.userId);
    if (!userSet) {
      userSet = new Set<ManagedWispSession>();
      this.sessionsByUser.set(session.userId, userSet);
    }
    userSet.add(session);
  }

  unregister(session: ManagedWispSession): void {
    const userSet = this.sessionsByUser.get(session.userId);
    if (!userSet) return;
    userSet.delete(session);
    if (userSet.size === 0) {
      this.sessionsByUser.delete(session.userId);
    }
  }

  getActiveUserCount(): number {
    return this.sessionsByUser.size;
  }

  getUserActiveStreams(userId: string): number {
    const userSet = this.sessionsByUser.get(userId);
    if (!userSet) return 0;
    let total = 0;
    for (const session of userSet) {
      total += session.getActiveStreamCount();
    }
    return total;
  }

  consumeDailyBytes(
    userId: string,
    bytes: number,
    dailyProxyMb: number,
  ): boolean {
    const today = getCurrentUtcDay();
    const limitBytes = dailyProxyMb * 1024 * 1024;
    const existing = this.dailyBytesByUser.get(userId);

    if (!existing || existing.day !== today) {
      if (bytes > limitBytes) {
        return false;
      }
      this.dailyBytesByUser.set(userId, { day: today, bytes });
      return true;
    }

    if (existing.bytes + bytes > limitBytes) {
      return false;
    }

    existing.bytes += bytes;
    return true;
  }

  getUserDailyBytes(userId: string): number {
    const today = getCurrentUtcDay();
    const existing = this.dailyBytesByUser.get(userId);
    if (!existing || existing.day !== today) {
      return 0;
    }
    return existing.bytes;
  }

  async revokeUser(userId: string, reason = "user_revoked"): Promise<number> {
    this.revokedUsers.add(userId);
    const sessions = Array.from(this.sessionsByUser.get(userId) ?? []);
    await Promise.all(sessions.map((session) => session.terminate(reason)));
    return sessions.length;
  }

  /**
   * Terminates active WebSockets and rejects any previously issued Wisp tickets
   * for this user (for up to max ticket TTL + margin) without permanently banning them.
   */
  async revokeUserSessions(
    userId: string,
    reason = "session_revoked",
    ttlMs = 150_000,
  ): Promise<number> {
    const cutoffSec = Math.floor(Date.now() / 1000);
    this.userRevokedBeforeSec.set(userId, {
      cutoffSec,
      expiresAtMs: Date.now() + ttlMs,
    });
    const sessions = Array.from(this.sessionsByUser.get(userId) ?? []);
    await Promise.all(sessions.map((session) => session.terminate(reason)));
    return sessions.length;
  }

  unrevokeUser(userId: string): void {
    this.revokedUsers.delete(userId);
    this.userRevokedBeforeSec.delete(userId);
  }

  async revokeTicket(
    jti: string,
    ttlMs = 150_000,
    reason = "ticket_revoked",
  ): Promise<number> {
    this.revokedTickets.set(jti, Date.now() + ttlMs);
    const matching: ManagedWispSession[] = [];
    for (const userSet of this.sessionsByUser.values()) {
      for (const session of userSet) {
        if (session.jti === jti) {
          matching.push(session);
        }
      }
    }
    await Promise.all(matching.map((session) => session.terminate(reason)));
    return matching.length;
  }

  async terminateAll(reason = "gateway_shutdown"): Promise<void> {
    const all: ManagedWispSession[] = [];
    for (const userSet of this.sessionsByUser.values()) {
      for (const session of userSet) {
        all.push(session);
      }
    }
    await Promise.all(all.map((session) => session.terminate(reason)));
  }
}
