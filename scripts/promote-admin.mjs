#!/usr/bin/env node
/**
 * Promotes an already-registered user (by 5-digit code or email) to the "admin" role
 * on Neon PostgreSQL or local PostgreSQL.
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." pnpm run db:promote-admin -- 10001
 *   DATABASE_URL="postgresql://..." pnpm run db:promote-admin -- admin@example.com
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const DB_DIST = join(REPO_ROOT, "packages/db/dist/index.js");

function toAsciiDigits(input) {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

function normalizeIdentifier(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ascii = toAsciiDigits(trimmed);
  if (/^\d{5}$/.test(ascii)) {
    return `${ascii}@afaq.local`;
  }
  const lower = trimmed.toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower)) {
    return lower;
  }
  return null;
}

if (!existsSync(DB_DIST)) {
  console.error(
    "Missing packages/db/dist/index.js. Run `pnpm --filter @afaq/db build` first.",
  );
  process.exit(1);
}

const rawUrl = process.env.DATABASE_URL?.trim();
if (!rawUrl) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

const rawArg = process.argv.slice(2).find((arg) => arg !== "--")?.trim() ?? "";
const targetEmail = normalizeIdentifier(rawArg);
if (!targetEmail) {
  console.error(
    "Provide a valid 5-digit user code (e.g. 10001) or email address.\nUsage: DATABASE_URL=... pnpm run db:promote-admin -- 10001",
  );
  process.exit(1);
}

const dbMod = await import(pathToFileURL(DB_DIST).href);
const handle = dbMod.createDatabaseClient(rawUrl);

try {
  const updated = await handle.db
    .update(dbMod.users)
    .set({ role: "admin", updatedAt: new Date() })
    .where(dbMod.eq(dbMod.users.email, targetEmail))
    .returning({ id: dbMod.users.id, email: dbMod.users.email, role: dbMod.users.role });

  if (!updated || updated.length === 0) {
    console.error(
      `No registered user found matching "${rawArg}". Register the account first via /ar/auth, then re-run this command.`,
    );
    process.exit(1);
  }

  console.log(
    `Promoted user "${rawArg}" (id=${updated[0].id}) to role="admin" on ${dbMod.getSafeDatabaseTarget(handle.config)}.`,
  );
} finally {
  await handle.close();
}
