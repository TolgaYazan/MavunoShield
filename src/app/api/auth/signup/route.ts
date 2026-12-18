import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth";
import { errorStatus } from "@/lib/errors";
import { createUser } from "@/lib/users";
import { firstIssueMessage, signupSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssueMessage(parsed.error) }, { status: 400 });
  }

  try {
    const user = createUser({
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      password: parsed.data.password,
    });
    await startSession(user.id);
    return NextResponse.json(
      { user },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create your account." },
      { status: errorStatus(error), headers: { "Cache-Control": "no-store" } },
    );
  }
}
