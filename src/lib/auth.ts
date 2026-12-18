import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { execute, queryOne } from "./db";
import type { AuthUser } from "./types";
import { ensureDemoUser, getUserById } from "./users";

const SESSION_COOKIE = "mavuno_session";
const SESSION_DAYS = 30;
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;

interface SessionRow {
  user_id: string;
  expires_at: string;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function startSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_SECONDS * 1000);

  execute("DELETE FROM sessions WHERE expires_at <= ?", now.toISOString());
  execute(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    hashToken(token),
    userId,
    now.toISOString(),
    expires.toISOString(),
  );

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.MAVUNOSHIELD_COOKIE_SECURE === "true",
    path: "/",
    expires,
    maxAge: SESSION_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    execute("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
  }
  store.delete(SESSION_COOKIE);
}

export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  ensureDemoUser();

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = queryOne<SessionRow>(
    "SELECT user_id, expires_at FROM sessions WHERE token_hash = ?",
    hashToken(token),
  );
  if (!session) return null;

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    execute("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
    return null;
  }

  const user = getUserById(session.user_id);
  if (!user) {
    execute("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
    return null;
  }
  return user;
});

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
