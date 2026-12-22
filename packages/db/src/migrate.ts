import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate as migrateNeon } from "drizzle-orm/neon-http/migrator";
import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import { createDatabaseClient } from "./client.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_FOLDER = resolve(currentDir, "../drizzle");

export async function runMigrations(
  rawUrl: string | undefined = process.env.DATABASE_URL,
  migrationsFolder: string = DEFAULT_MIGRATIONS_FOLDER,
): Promise<void> {
  const handle = createDatabaseClient(rawUrl);
  try {
    if (handle.provider === "neon") {
      await migrateNeon(
        handle.db as unknown as Parameters<typeof migrateNeon>[0],
        { migrationsFolder },
      );
    } else {
      await migrateNodePg(handle.db, { migrationsFolder });
    }
  } finally {
    await handle.close();
  }
}
