import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { execute, queryOne } from "./db";
import { ConflictError } from "./errors";
import type { AuthUser } from "./types";

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

const PASSWORD_KEY_LENGTH = 64;

export const DEMO_USER_ID = "usr_demo";
export const DEMO_EMAIL = "demo@mavunoshield.local";
export const DEMO_PASSWORD = "mavuno2026";
export const DEMO_NAME = "Mary Wambui";
export const DEMO_PHONE = "+254 712 345 678";

function mapUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at,
  };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, PASSWORD_KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  try {
    const expected = Buffer.from(parts[2], "hex");
    const candidate = scryptSync(password, parts[1], expected.length);
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

/**
 * Creates the local walkthrough account and adopts policies that pre-date
 * sign-in. Existing demo data stays visible under one coherent account.
 */
export function ensureDemoUser(): AuthUser {
  let row = queryOne<UserRow>("SELECT * FROM users WHERE id = ?", DEMO_USER_ID);
  if (!row) {
    const now = new Date().toISOString();
    execute(
      `INSERT OR IGNORE INTO users (id, name, email, phone, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      DEMO_USER_ID,
      DEMO_NAME,
      DEMO_EMAIL,
      DEMO_PHONE,
      hashPassword(DEMO_PASSWORD),
      now,
      now,
    );
    row = queryOne<UserRow>("SELECT * FROM users WHERE id = ?", DEMO_USER_ID);
  }
  if (!row) throw new Error("Could not create the demo account");

  execute(
    `UPDATE policies
        SET user_id = ?, farmer_name = ?, farmer_phone = COALESCE(farmer_phone, ?)
      WHERE user_id IS NULL`,
    DEMO_USER_ID,
    DEMO_NAME,
    DEMO_PHONE,
  );

  return mapUser(row);
}

function getUserRowByEmail(email: string): UserRow | undefined {
  return queryOne<UserRow>("SELECT * FROM users WHERE email = ?", email.trim().toLowerCase());
}

export function getUserById(id: string): AuthUser | null {
  const row = queryOne<UserRow>("SELECT * FROM users WHERE id = ?", id);
  return row ? mapUser(row) : null;
}

export function getUserByEmail(email: string): AuthUser | null {
  const row = getUserRowByEmail(email);
  return row ? mapUser(row) : null;
}

export function createUser(input: {
  name: string;
  email: string;
  phone?: string | null;
  password: string;
}): AuthUser {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone?.trim() ? input.phone.trim().slice(0, 32) : null;

  if (getUserRowByEmail(email)) {
    throw new ConflictError("An account with this email already exists.");
  }

  const now = new Date().toISOString();
  const id = `usr_${randomBytes(8).toString("hex")}`;
  try {
    execute(
      `INSERT INTO users (id, name, email, phone, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      email,
      phone,
      hashPassword(input.password),
      now,
      now,
    );
  } catch (error) {
    if (error instanceof Error && /unique/i.test(error.message)) {
      throw new ConflictError("An account with this email already exists.");
    }
    throw error;
  }

  return {
    id,
    name,
    email,
    phone,
    createdAt: now,
  };
}

export function authenticateUser(email: string, password: string): AuthUser | null {
  ensureDemoUser();
  const row = getUserRowByEmail(email);
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return mapUser(row);
}
