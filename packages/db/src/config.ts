import { z } from "zod";

export const DatabaseProviderSchema = z.enum(["neon", "postgres"]);

export type DatabaseProvider = z.infer<typeof DatabaseProviderSchema>;

export interface DatabaseConfig {
  readonly connectionString: string;
  readonly provider: DatabaseProvider;
  readonly sslRequired: boolean;
}

const PostgresUrlSchema = z
  .string()
  .trim()
  .min(1, "DATABASE_URL is required")
  .refine(
    (value) =>
      value.startsWith("postgres://") || value.startsWith("postgresql://"),
    "DATABASE_URL must use the postgres:// or postgresql:// scheme",
  );

/**
 * Parses and validates DATABASE_URL without ever echoing credentials
 * in error messages or returned metadata.
 */
export function parseDatabaseConfig(
  rawUrl: string | undefined,
): DatabaseConfig {
  const parsed = PostgresUrlSchema.safeParse(rawUrl ?? "");
  if (!parsed.success) {
    throw new Error(
      "Invalid database configuration: DATABASE_URL must be a valid PostgreSQL connection URI.",
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(parsed.data);
  } catch {
    throw new Error(
      "Invalid database configuration: DATABASE_URL could not be parsed as a valid URI.",
    );
  }

  if (!parsedUrl.hostname) {
    throw new Error(
      "Invalid database configuration: DATABASE_URL is missing a hostname.",
    );
  }

  const isNeonHost = parsedUrl.hostname.endsWith(".neon.tech");
  const sslMode = parsedUrl.searchParams.get("sslmode");

  return {
    connectionString: parsed.data,
    provider: isNeonHost ? "neon" : "postgres",
    sslRequired: isNeonHost || sslMode === "require" || sslMode === "verify-full",
  };
}

/**
 * Returns a redacted host summary safe for structured startup diagnostics.
 */
export function getSafeDatabaseTarget(config: DatabaseConfig): string {
  const parsedUrl = new URL(config.connectionString);
  const databaseName = parsedUrl.pathname.replace(/^\//, "") || "default";
  return `${config.provider}://${parsedUrl.hostname}/${databaseName}`;
}
