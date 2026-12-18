import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getFiberStatus } from "@/lib/fiber/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  }

  const status = await getFiberStatus();
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
