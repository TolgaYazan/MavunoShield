import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, errorStatus } from "@/lib/errors";
import { evaluatePolicy } from "@/lib/fiber/workflows";
import { getPolicy } from "@/lib/policies";
import { evaluateSchema, firstIssueMessage } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to check your rainfall." }, { status: 401 });
  }

  const { id } = await context.params;
  const owned = getPolicy(id);
  if (!owned || owned.userId !== user.id) {
    return NextResponse.json({ error: `Policy ${id} was not found.` }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = evaluateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssueMessage(parsed.error) }, { status: 400 });
  }

  try {
    const result = await evaluatePolicy(id, {
      mode: parsed.data.mode,
      simulatedRainfallMm: parsed.data.simulatedRainfallMm,
      endDate: parsed.data.endDate,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = errorStatus(error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not evaluate policy",
        code: error instanceof AppError ? error.code : "EVALUATION_FAILED",
        policyId: id,
        policy: getPolicy(id),
      },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
