import { NextResponse } from "next/server";
import { HealthStatusSchema } from "@afaq/shared";

export async function GET() {
  const payload = HealthStatusSchema.parse({
    status: "ok",
    service: "afaq-web",
    version: "0.1.0",
    phase: "0",
    uptimeSeconds: Number(process.uptime().toFixed(2)),
    timestamp: new Date().toISOString(),
  });

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
