import pino, { type DestinationStream, type Logger } from "pino";

export const REDACTED_LOG_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['set-cookie']",
  "headers.authorization",
  "headers.cookie",
  "password",
  "*.password",
  "token",
  "*.token",
  "ticket",
  "*.ticket",
  "passphrase",
  "*.passphrase",
  "apiKey",
  "*.apiKey",
  "secret",
  "*.secret",
  "targetUrl",
  "*.targetUrl",
  "browsingUrl",
  "*.browsingUrl",
] as const;

export type GatewayLogLevel =
  | "fatal"
  | "error"
  | "warn"
  | "info"
  | "debug"
  | "trace"
  | "silent";

export function createGatewayLogger(
  level: GatewayLogLevel = "info",
  destination?: DestinationStream,
): Logger {
  const options = {
    name: "afaq-gateway",
    level,
    redact: {
      paths: [...REDACTED_LOG_PATHS],
      censor: "[REDACTED]",
    },
    serializers: {
      req(request: { method?: string; url?: string }) {
        // Strip query strings and path-embedded tickets from logged URLs.
        const rawUrl = request.url ?? "";
        const safePath = (rawUrl.split("?")[0] ?? "").replace(
          /^\/wisp\/t\/[^/]+/,
          "/wisp/t/[REDACTED]",
        );
        return {
          method: request.method,
          path: safePath,
        };
      },
    },
  };

  return destination ? pino(options, destination) : pino(options);
}
