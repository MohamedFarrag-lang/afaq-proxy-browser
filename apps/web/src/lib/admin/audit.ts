import { createHash, randomUUID } from "node:crypto";
import { auditLogs, errorEvents, getDb, sql } from "@afaq/db";
import { sanitizeErrorMessage } from "@afaq/shared";

export interface RecordAdminAuditInput {
  readonly adminId: string;
  readonly action: string;
  readonly targetUserId?: string | null;
  readonly metadata?: Record<string, unknown>;
}

function sanitizeMetadata(
  raw: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!raw) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.includes("password") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("token") ||
      lowerKey.includes("cookie") ||
      lowerKey.includes("url")
    ) {
      continue;
    }
    if (typeof value === "string") {
      clean[key] = sanitizeErrorMessage(value, 200);
    } else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 50).map((item) =>
        typeof item === "string" ? sanitizeErrorMessage(item, 120) : item,
      );
    } else if (typeof value === "object") {
      clean[key] = sanitizeMetadata(value as Record<string, unknown>);
    }
  }
  return clean;
}

export async function recordAdminAudit(
  input: RecordAdminAuditInput,
): Promise<string> {
  const id = `audit_${randomUUID()}`;
  await getDb().insert(auditLogs).values({
    id,
    adminId: input.adminId,
    action: input.action.slice(0, 80),
    targetUserId: input.targetUserId ?? null,
    metadataJson: sanitizeMetadata(input.metadata),
  });
  return id;
}

export interface RecordSanitizedErrorInput {
  readonly source: "web" | "gateway" | "auth" | "policy";
  readonly errorCode: string;
  readonly message: string;
  readonly stackSignature?: string;
  readonly retentionDays?: number;
}

/**
 * Deduplicates and stores operational errors in error_events after stripping
 * URLs, tokens, emails, and credentials.
 */
export async function recordSanitizedErrorEvent(
  input: RecordSanitizedErrorInput,
): Promise<void> {
  const sanitizedMessage = sanitizeErrorMessage(input.message);
  const stackHash = createHash("sha256")
    .update(
      `${input.source}|${input.errorCode}|${input.stackSignature ?? sanitizedMessage}`,
    )
    .digest("hex");

  const retentionMs = (input.retentionDays ?? 14) * 24 * 60 * 60 * 1000;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + retentionMs);

  await getDb()
    .insert(errorEvents)
    .values({
      id: `err_${randomUUID()}`,
      source: input.source,
      errorCode: input.errorCode.slice(0, 64),
      sanitizedMessage,
      stackHash,
      occurrences: 1,
      lastSeenAt: now,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: errorEvents.stackHash,
      set: {
        occurrences: sql`${errorEvents.occurrences} + 1`,
        lastSeenAt: now,
        expiresAt,
        sanitizedMessage,
      },
    });
}
