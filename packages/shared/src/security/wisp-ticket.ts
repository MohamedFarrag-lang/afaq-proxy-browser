import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const WISP_TICKET_MAX_TTL_SECONDS = 120;
export const WISP_TICKET_MIN_SECRET_LENGTH = 32;
const CLOCK_SKEW_TOLERANCE_SECONDS = 5;

export const WispTicketLimitsSchema = z.object({
  maxConcurrentWs: z.number().int().min(1).max(20),
  maxConcurrentStreams: z.number().int().min(1).max(256),
  dailyProxyMb: z.number().int().min(1).max(102_400),
});

export type WispTicketLimits = z.infer<typeof WispTicketLimitsSchema>;

export const WispTicketPayloadSchema = z.object({
  v: z.literal(1),
  jti: z.string().min(16).max(64),
  sub: z.string().min(1).max(128),
  role: z.enum(["user", "admin"]),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
  limits: WispTicketLimitsSchema,
});

export type WispTicketPayload = z.infer<typeof WispTicketPayloadSchema>;

export interface IssueWispTicketInput {
  readonly userId: string;
  readonly role: "user" | "admin";
  readonly limits: WispTicketLimits;
  readonly ttlSeconds?: number;
  readonly nowSeconds?: number;
}

export interface IssuedWispTicket {
  readonly ticket: string;
  readonly payload: WispTicketPayload;
  readonly expiresAt: string;
}

export type WispTicketVerificationFailureReason =
  | "invalid_secret"
  | "malformed"
  | "invalid_signature"
  | "invalid_payload"
  | "ttl_exceeded"
  | "not_yet_valid"
  | "expired"
  | "revoked"
  | "user_banned";

export type WispTicketVerificationResult =
  | { readonly valid: true; readonly payload: WispTicketPayload }
  | { readonly valid: false; readonly reason: WispTicketVerificationFailureReason };

export interface VerifyWispTicketOptions {
  readonly nowSeconds?: number;
  readonly isRevoked?: (payload: WispTicketPayload) => boolean | Promise<boolean>;
  readonly isUserBanned?: (userId: string) => boolean | Promise<boolean>;
}

function assertValidSecret(secret: string): void {
  if (secret.length < WISP_TICKET_MIN_SECRET_LENGTH) {
    throw new Error(
      `WISP_TICKET_SECRET must be at least ${WISP_TICKET_MIN_SECRET_LENGTH} characters long.`,
    );
  }
}

function computeSignature(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

/**
 * Signs a short-lived (<= 120s) HMAC-SHA256 Wisp ticket bound to a single user
 * and their enforced runtime concurrency/bandwidth limits.
 */
export function signWispTicket(
  input: IssueWispTicketInput,
  secret: string,
): IssuedWispTicket {
  assertValidSecret(secret);

  const ttl = input.ttlSeconds ?? WISP_TICKET_MAX_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > WISP_TICKET_MAX_TTL_SECONDS) {
    throw new Error(
      `Wisp ticket TTL must be an integer between 1 and ${WISP_TICKET_MAX_TTL_SECONDS} seconds.`,
    );
  }

  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload = WispTicketPayloadSchema.parse({
    v: 1,
    jti: randomBytes(16).toString("hex"),
    sub: input.userId,
    role: input.role,
    iat: nowSeconds,
    exp: nowSeconds + ttl,
    limits: input.limits,
  });

  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signature = computeSignature(encodedPayload, secret);

  return {
    ticket: `${encodedPayload}.${signature}`,
    payload,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

/**
 * Verifies a signed Wisp ticket using constant-time HMAC comparison, TTL bounds,
 * expiration check, and optional live revocation / user-ban hooks.
 */
export async function verifyWispTicket(
  ticket: string,
  secret: string,
  options: VerifyWispTicketOptions = {},
): Promise<WispTicketVerificationResult> {
  if (secret.length < WISP_TICKET_MIN_SECRET_LENGTH) {
    return { valid: false, reason: "invalid_secret" };
  }

  const segments = ticket.split(".");
  if (segments.length !== 2) {
    return { valid: false, reason: "malformed" };
  }

  const [encodedPayload, providedSignature] = segments;
  if (!encodedPayload || !providedSignature) {
    return { valid: false, reason: "malformed" };
  }

  const expectedSignature = computeSignature(encodedPayload, secret);
  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: "invalid_signature" };
  }

  let rawJson: unknown;
  try {
    const decoded = Buffer.from(encodedPayload, "base64url").toString("utf8");
    rawJson = JSON.parse(decoded);
  } catch {
    return { valid: false, reason: "malformed" };
  }

  const parsed = WispTicketPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return { valid: false, reason: "invalid_payload" };
  }

  const payload = parsed.data;
  const lifetime = payload.exp - payload.iat;
  if (lifetime < 1 || lifetime > WISP_TICKET_MAX_TTL_SECONDS) {
    return { valid: false, reason: "ttl_exceeded" };
  }

  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (payload.iat > nowSeconds + CLOCK_SKEW_TOLERANCE_SECONDS) {
    return { valid: false, reason: "not_yet_valid" };
  }
  if (nowSeconds >= payload.exp) {
    return { valid: false, reason: "expired" };
  }

  if (options.isRevoked && (await options.isRevoked(payload))) {
    return { valid: false, reason: "revoked" };
  }

  if (options.isUserBanned && (await options.isUserBanned(payload.sub))) {
    return { valid: false, reason: "user_banned" };
  }

  return { valid: true, payload };
}
