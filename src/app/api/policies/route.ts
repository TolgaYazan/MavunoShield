import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { errorStatus } from "@/lib/errors";
import { activatePolicy, PolicyActivationError } from "@/lib/fiber/workflows";
import { createQuotedPolicy, getPolicy, listEvents, listPolicies } from "@/lib/policies";
import type { PolicyStatus } from "@/lib/types";
import { createPolicySchema, firstIssueMessage } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POLICY_STATUSES: PolicyStatus[] = [
  "QUOTED",
  "ACTIVATING",
  "LOCKED",
  "PAID_OUT",
  "RETURNED",
  "ACTIVATION_FAILED",
  "REFUNDED",
  "REFUND_PENDING",
  "EXPIRED",
];

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to view your policies." }, { status: 401 });
  }

  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const limitParam = Number(url.searchParams.get("limit") ?? 0);
  const statuses =
    status && (POLICY_STATUSES as string[]).includes(status) ? [status as PolicyStatus] : undefined;
  const policies = listPolicies({
    userId: user.id,
    statuses,
    limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : undefined,
  });
  return NextResponse.json({ policies }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to get covered." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = createPolicySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssueMessage(parsed.error) }, { status: 400 });
  }

  let policyId: string | null = null;
  try {
    const quoted = createQuotedPolicy({
      userId: user.id,
      farmerName: user.name,
      farmerPhone: user.phone,
      county: parsed.data.county,
      ward: parsed.data.ward,
      crop: parsed.data.crop,
      coverKes: parsed.data.coverKes,
    });
    policyId = quoted.id;
    const active = await activatePolicy(quoted.id);
    return NextResponse.json(
      { policy: active, events: listEvents(active.id) },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof PolicyActivationError) {
      return NextResponse.json(
        {
          error: error.message,
          policyId: error.policyId,
          refunded: error.refunded,
          policy: getPolicy(error.policyId),
        },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not activate policy",
        policyId,
        policy: policyId ? getPolicy(policyId) : undefined,
      },
      { status: errorStatus(error) },
    );
  }
}
