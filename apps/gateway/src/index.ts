import { loadGatewayConfig } from "./config.js";
import { createGatewayServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadGatewayConfig();
  const runtime = createGatewayServer(config);

  const shutdown = async (signal: string) => {
    runtime.app.log.info({ signal }, "Shutting down gateway gracefully");
    await runtime.close();
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await runtime.app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error("Failed to start gateway:", error);
  process.exit(1);
});
