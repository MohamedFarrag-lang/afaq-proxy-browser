import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import {
  drizzle as drizzleNodePg,
  type NodePgDatabase,
} from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  parseDatabaseConfig,
  type DatabaseConfig,
  type DatabaseProvider,
} from "./config.js";
import { dbSchema } from "./schema.js";

export type AfaqDatabase = NodePgDatabase<typeof dbSchema>;

export interface DatabaseClientHandle {
  readonly db: AfaqDatabase;
  readonly config: DatabaseConfig;
  readonly provider: DatabaseProvider;
  close(): Promise<void>;
}

/**
 * Creates a Drizzle ORM client automatically choosing the Neon serverless HTTP
 * driver for *.neon.tech URIs and standard node-postgres Pool for local PostgreSQL.
 */
export function createDatabaseClient(
  rawUrl: string | undefined = process.env.DATABASE_URL,
): DatabaseClientHandle {
  const config = parseDatabaseConfig(rawUrl);

  if (config.provider === "neon") {
    const sql = neon(config.connectionString);
    const db = drizzleNeon({ client: sql, schema: dbSchema }) as unknown as AfaqDatabase;
    return {
      db,
      config,
      provider: "neon",
      async close() {
        // Neon HTTP transport is stateless and requires no teardown.
      },
    };
  }

  const pool = new Pool({
    connectionString: config.connectionString,
    max: 10,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    ssl: config.sslRequired ? { rejectUnauthorized: true } : undefined,
  });

  const db = drizzleNodePg(pool, { schema: dbSchema });

  return {
    db,
    config,
    provider: "postgres",
    async close() {
      await pool.end();
    },
  };
}

let cachedHandle: DatabaseClientHandle | null = null;
let cachedUrl: string | undefined;

export function getDatabaseHandle(): DatabaseClientHandle {
  const currentUrl = process.env.DATABASE_URL;
  if (!cachedHandle || cachedUrl !== currentUrl) {
    cachedHandle = createDatabaseClient(currentUrl);
    cachedUrl = currentUrl;
  }
  return cachedHandle;
}

export function getDb(): AfaqDatabase {
  return getDatabaseHandle().db;
}

export async function closeSharedDatabase(): Promise<void> {
  if (cachedHandle) {
    await cachedHandle.close();
    cachedHandle = null;
    cachedUrl = undefined;
  }
}
