import { describe, expect, it } from "vitest";
import {
  WISP_TICKET_MAX_TTL_SECONDS,
  signWispTicket,
  verifyWispTicket,
} from "./wisp-ticket.js";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const OTHER_SECRET = "fedcba9876543210fedcba9876543210fedcba9876543210";

const DEFAULT_LIMITS = {
  maxConcurrentWs: 2,
  maxConcurrentStreams: 32,
  dailyProxyMb: 500,
} as const;

describe("Signed Wisp Connection Tickets (HMAC-SHA256)", () => {
  it("signs and verifies a valid 120-second ticket bound to userId and limits", async () => {
    const issued = signWispTicket(
      {
        userId: "user_123",
        role: "user",
        limits: DEFAULT_LIMITS,
        nowSeconds: 1_700_000_000,
      },
      TEST_SECRET,
    );

    expect(issued.payload.exp - issued.payload.iat).toBe(
      WISP_TICKET_MAX_TTL_SECONDS,
    );

    const verified = await verifyWispTicket(issued.ticket, TEST_SECRET, {
      nowSeconds: 1_700_000_050,
    });

    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.payload.sub).toBe("user_123");
      expect(verified.payload.role).toBe("user");
      expect(verified.payload.limits).toEqual(DEFAULT_LIMITS);
    }
  });

  it("rejects expired tickets cleanly", async () => {
    const issued = signWispTicket(
      {
        userId: "user_123",
        role: "user",
        limits: DEFAULT_LIMITS,
        ttlSeconds: 60,
        nowSeconds: 1_700_000_000,
      },
      TEST_SECRET,
    );

    const verified = await verifyWispTicket(issued.ticket, TEST_SECRET, {
      nowSeconds: 1_700_000_060,
    });

    expect(verified).toEqual({ valid: false, reason: "expired" });
  });

  it("rejects tampered payloads, wrong secrets, and malformed tickets", async () => {
    const issued = signWispTicket(
      {
        userId: "user_123",
        role: "user",
        limits: DEFAULT_LIMITS,
        nowSeconds: 1_700_000_000,
      },
      TEST_SECRET,
    );

    // Wrong signing secret
    expect(
      await verifyWispTicket(issued.ticket, OTHER_SECRET, {
        nowSeconds: 1_700_000_010,
      }),
    ).toEqual({ valid: false, reason: "invalid_signature" });

    // Tampered payload elevating role to admin
    const [, sig] = issued.ticket.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...issued.payload, role: "admin" }),
      "utf8",
    ).toString("base64url");
    expect(
      await verifyWispTicket(`${tamperedPayload}.${sig}`, TEST_SECRET, {
        nowSeconds: 1_700_000_010,
      }),
    ).toEqual({ valid: false, reason: "invalid_signature" });

    // Malformed strings
    expect(await verifyWispTicket("not-a-ticket", TEST_SECRET)).toEqual({
      valid: false,
      reason: "malformed",
    });
    expect(await verifyWispTicket("a.b.c", TEST_SECRET)).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("rejects banned users and revoked ticket IDs", async () => {
    const issued = signWispTicket(
      {
        userId: "user_banned_99",
        role: "user",
        limits: DEFAULT_LIMITS,
        nowSeconds: 1_700_000_000,
      },
      TEST_SECRET,
    );

    const bannedResult = await verifyWispTicket(issued.ticket, TEST_SECRET, {
      nowSeconds: 1_700_000_010,
      isUserBanned: (userId) => userId === "user_banned_99",
    });
    expect(bannedResult).toEqual({ valid: false, reason: "user_banned" });

    const revokedResult = await verifyWispTicket(issued.ticket, TEST_SECRET, {
      nowSeconds: 1_700_000_010,
      isRevoked: (payload) => payload.jti === issued.payload.jti,
    });
    expect(revokedResult).toEqual({ valid: false, reason: "revoked" });
  });

  it("enforces maximum 120s TTL and minimum secret length at issuance time", () => {
    expect(() =>
      signWispTicket(
        { userId: "u1", role: "user", limits: DEFAULT_LIMITS, ttlSeconds: 121 },
        TEST_SECRET,
      ),
    ).toThrow(/120/);

    expect(() =>
      signWispTicket(
        { userId: "u1", role: "user", limits: DEFAULT_LIMITS },
        "short-secret",
      ),
    ).toThrow(/32/);
  });
});
