import { NextResponse } from "next/server";
import { count, getDb, userQuotas } from "@afaq/db";
import { AdminPoliciesUpdateSchema } from "@afaq/shared";
import { recordAdminAudit } from "@/lib/admin/audit";
import { syncPoliciesToGateway } from "@/lib/admin/gateway-client";
import { requireAdminSession } from "@/lib/auth";
import { loadGlobalPolicies, saveGlobalPolicies } from "@/lib/policy-enforcement";

export async function GET(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [policies, [customQuotaAgg]] = await Promise.all([
    loadGlobalPolicies(),
    getDb().select({ total: count() }).from(userQuotas),
  ]);

  return NextResponse.json(
    {
      policies,
      customUserQuotasCount: customQuotaAgg?.total ?? 0,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function PUT(request: Request): Promise<Response> {
  const adminCheck = await requireAdminSession(request.headers);
  if (!adminCheck.ok) {
    return NextResponse.json(
      { error: adminCheck.error },
      { status: adminCheck.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json_body" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = AdminPoliciesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_policies_payload", details: parsed.error.flatten() },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const saved = await saveGlobalPolicies({
    limits: parsed.data.limits,
    blockedDomains: parsed.data.blockedDomains,
    updatedBy: adminCheck.session.user.id,
  });

  const gatewaySync = await syncPoliciesToGateway({
    blockedDomains: saved.blockedDomains,
  });

  const auditId = await recordAdminAudit({
    adminId: adminCheck.session.user.id,
    action: "policies.updated",
    metadata: {
      limits: saved.limits,
      blockedDomainsCount: saved.blockedDomains.length,
      gatewaySynced: gatewaySync.synced,
    },
  });

  return NextResponse.json(
    {
      status: "ok",
      policies: saved,
      gatewaySync,
      auditId,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
