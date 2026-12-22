import { describe, expect, it } from "vitest";
import { getSafeDatabaseTarget, parseDatabaseConfig } from "./index.js";

describe("@afaq/db configuration parser", () => {
  it("detects Neon PostgreSQL URIs and enforces SSL metadata", () => {
    const config = parseDatabaseConfig(
      "postgresql://neondb_owner:super_secret_pw@ep-cool-hill-12345.us-east-2.aws.neon.tech/neondb?sslmode=require",
    );

    expect(config.provider).toBe("neon");
    expect(config.sslRequired).toBe(true);

    const safeTarget = getSafeDatabaseTarget(config);
    expect(safeTarget).toBe(
      "neon://ep-cool-hill-12345.us-east-2.aws.neon.tech/neondb",
    );
    expect(safeTarget).not.toContain("super_secret_pw");
    expect(safeTarget).not.toContain("neondb_owner");
  });

  it("rejects invalid URIs without leaking secret values in errors", () => {
    const secret = "mysql://root:TOP_SECRET_PASSWORD@internal-db:3306/app";
    expect(() => parseDatabaseConfig(secret)).toThrow(/Invalid database configuration/);
    try {
      parseDatabaseConfig(secret);
    } catch (error) {
      expect(String(error)).not.toContain("TOP_SECRET_PASSWORD");
    }
  });
});
