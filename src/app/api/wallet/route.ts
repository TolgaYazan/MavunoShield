import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listLedger } from "@/lib/policies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to view your wallet." }, { status: 401 });
  }

  const ledger = listLedger({ userId: user.id, limit: 100 });
  return NextResponse.json(
    { ledger, asset: "RUSD" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
