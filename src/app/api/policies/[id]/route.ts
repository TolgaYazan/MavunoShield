import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPolicyDetails } from "@/lib/policies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to view this policy." }, { status: 401 });
  }

  const { id } = await context.params;
  const details = getPolicyDetails(id, user.id);
  if (!details) {
    return NextResponse.json({ error: `Policy ${id} was not found.` }, { status: 404 });
  }
  return NextResponse.json(details, { headers: { "Cache-Control": "no-store" } });
}
