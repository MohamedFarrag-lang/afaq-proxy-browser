#!/usr/bin/env node
/**
 * Applies Drizzle SQL migrations (packages/db/drizzle/) to Neon PostgreSQL
 * or local PostgreSQL without logging credentials.
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." pnpm run db:migrate
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const DB_DIST = join(REPO_ROOT, "packages/db/dist/index.js");

if (!existsSync(DB_DIST)) {
  console.error(
    "Missing packages/db/dist/index.js. Run `pnpm --filter @afaq/db build` first.",
  );
  process.exit(1);
}

const rawUrl = process.env.DATABASE_URL?.trim();
if (!rawUrl) {
  console.error(
    "DATABASE_URL is required. Example: DATABASE_URL='postgresql://...neon.tech/neondb?sslmode=require' pnpm run db:migrate",
  );
  process.exit(1);
}

const dbMod = await import(pathToFileURL(DB_DIST).href);
const config = dbMod.parseDatabaseConfig(rawUrl);
const safeTarget = dbMod.getSafeDatabaseTarget(config);

console.log(`Applying Afaq SQL migrations to ${safeTarget} ...`);
await dbMod.runMigrations(rawUrl);
console.log(`Migrations applied successfully to ${safeTarget}.`);
