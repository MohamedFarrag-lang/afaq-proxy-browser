import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, captcha } from "better-auth/plugins";
import {
  betterAuthDrizzleSchema,
  getDb,
  type AfaqDatabase,
} from "@afaq/db";

const MIN_AUTH_SECRET_LENGTH = 32;

function resolveAuthSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < MIN_AUTH_SECRET_LENGTH) {
    throw new Error(
      `BETTER_AUTH_SECRET must be set and at least ${MIN_AUTH_SECRET_LENGTH} characters long.`,
    );
  }
  return secret;
}

function resolveBaseUrl(): string {
  return (
    process.env.BETTER_AUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000"
  );
}

function resolveTrustedOrigins(baseUrl: string): string[] {
  const origins = new Set<string>([baseUrl]);
  const configuredOrigins = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.startsWith("http://") || origin.startsWith("https://"));
  for (const origin of configuredOrigins) {
    origins.add(origin);
  }
  try {
    const parsed = new URL(baseUrl);
    if (parsed.hostname === "127.0.0.1") {
      origins.add(`${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ""}`);
    } else if (parsed.hostname === "localhost") {
      origins.add(`${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ""}`);
    }
  } catch {
    // Keep baseUrl only
  }
  return Array.from(origins);
}

export function createAuth(database: AfaqDatabase = getDb()) {
  const baseUrl = resolveBaseUrl();
  const isHttps = baseUrl.startsWith("https://");
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim();

  const plugins = [
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
    }),
    ...(turnstileSecret
      ? [
          captcha({
            provider: "cloudflare-turnstile" as const,
            secretKey: turnstileSecret,
            endpoints: ["/sign-in/email", "/sign-up/email"],
          }),
        ]
      : []),
  ];

  return betterAuth({
    appName: "Afaq",
    baseURL: baseUrl,
    trustedOrigins: resolveTrustedOrigins(baseUrl),
    secret: resolveAuthSecret(),
    database: drizzleAdapter(database, {
      provider: "pg",
      schema: betterAuthDrizzleSchema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 5,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      useSecureCookies: isHttps,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: isHttps,
        path: "/",
      },
    },
    plugins,
  });
}

export type AfaqAuth = ReturnType<typeof createAuth>;

let cachedAuth: AfaqAuth | null = null;
let cachedKey: string | null = null;

export function getAuth(): AfaqAuth {
  const key = [
    process.env.DATABASE_URL ?? "",
    process.env.BETTER_AUTH_SECRET ?? "",
    process.env.BETTER_AUTH_URL ?? "",
    process.env.ALLOWED_ORIGINS ?? "",
    process.env.TURNSTILE_SECRET_KEY ?? "",
  ].join("|");

  if (!cachedAuth || cachedKey !== key) {
    cachedAuth = createAuth();
    cachedKey = key;
  }
  return cachedAuth;
}

export function resetAuthCacheForTesting(): void {
  cachedAuth = null;
  cachedKey = null;
}

export interface AuthenticatedSession {
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly name: string;
    readonly role: "user" | "admin";
    readonly banned: boolean;
  };
  readonly sessionId: string;
}

export function isAuthRuntimeConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() &&
      (process.env.BETTER_AUTH_SECRET?.length ?? 0) >= MIN_AUTH_SECRET_LENGTH,
  );
}

export type SessionGuardResult =
  | { readonly ok: true; readonly session: AuthenticatedSession }
  | { readonly ok: false; readonly status: 401 | 403 | 503; readonly error: string };

export async function requireAuthenticatedSession(
  headers: Headers,
): Promise<SessionGuardResult> {
  if (!isAuthRuntimeConfigured()) {
    return { ok: false, status: 503, error: "auth_service_unconfigured" };
  }

  const result = await getAuth().api.getSession({ headers });
  if (!result || !result.user || !result.session) {
    return { ok: false, status: 401, error: "authentication_required" };
  }

  const rawUser = result.user as {
    id: string;
    email: string;
    name: string;
    role?: string | null;
    banned?: boolean | null;
  };

  if (rawUser.banned === true) {
    return { ok: false, status: 403, error: "account_banned" };
  }

  const role: "user" | "admin" = rawUser.role === "admin" ? "admin" : "user";

  return {
    ok: true,
    session: {
      user: {
        id: rawUser.id,
        email: rawUser.email,
        name: rawUser.name,
        role,
        banned: false,
      },
      sessionId: result.session.id,
    },
  };
}

export async function requireAdminSession(
  headers: Headers,
): Promise<SessionGuardResult> {
  const authCheck = await requireAuthenticatedSession(headers);
  if (!authCheck.ok) {
    return authCheck;
  }

  if (authCheck.session.user.role !== "admin") {
    return { ok: false, status: 403, error: "admin_role_required" };
  }

  return authCheck;
}
