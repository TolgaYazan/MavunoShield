import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type DbParam = string | number | null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  farmer_name TEXT NOT NULL,
  farmer_phone TEXT,
  county TEXT NOT NULL,
  ward TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  crop TEXT NOT NULL,
  cover_kes INTEGER NOT NULL,
  premium_kes INTEGER NOT NULL,
  risk_multiplier REAL NOT NULL,
  cover_rusd_base TEXT NOT NULL,
  premium_rusd_base TEXT NOT NULL,
  fx_rate REAL NOT NULL,
  threshold_mm REAL NOT NULL DEFAULT 15,
  window_days INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL,
  verdict TEXT,
  verdict_mode TEXT,
  rainfall_mm REAL,
  verdict_note TEXT,
  premium_payment_hash TEXT,
  hold_payment_hash TEXT,
  payout_payment_hash TEXT,
  created_at TEXT NOT NULL,
  activated_at TEXT,
  settled_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_secrets (
  policy_id TEXT PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,
  preimage TEXT NOT NULL,
  payment_hash TEXT NOT NULL,
  hold_invoice TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_events (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  fiber_ref TEXT,
  level TEXT NOT NULL DEFAULT 'info',
  metadata TEXT
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  policy_id TEXT,
  kind TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount_base TEXT NOT NULL,
  asset TEXT NOT NULL DEFAULT 'RUSD',
  payment_hash TEXT,
  method TEXT,
  status TEXT NOT NULL DEFAULT 'settled',
  counterparty TEXT,
  memo TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_policies_created ON policies(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_policies_status ON policies(status);
CREATE INDEX IF NOT EXISTS idx_events_policy ON policy_events(policy_id, at ASC);
CREATE INDEX IF NOT EXISTS idx_events_at ON policy_events(at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_created ON ledger_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_policy ON ledger_entries(policy_id);
`;

export function resolveDbPath(): string {
  const configured = process.env.MAVUNOSHIELD_DB_PATH?.trim();
  if (configured) {
    // Runtime-only path; keep Turbopack from tracing the entire project for it.
    return path.isAbsolute(configured)
      ? configured
      : path.resolve(/* turbopackIgnore: true */ process.cwd(), configured);
  }
  return path.join(process.cwd(), "data", "mavunoshield.db");
}

interface DbHolder {
  db?: DatabaseSync;
  dbPath?: string;
}

const holder = globalThis as typeof globalThis & { __mavunoDbHolder?: DbHolder };
const dbHolder = (holder.__mavunoDbHolder ??= {});

export function getDb(): DatabaseSync {
  const dbPath = resolveDbPath();
  if (dbHolder.db && dbHolder.dbPath === dbPath) return dbHolder.db;

  if (dbHolder.db) {
    try {
      dbHolder.db.close();
    } catch {
      // ignore close errors on path switch
    }
  }

  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);

  // Add account ownership to databases created before sign-in existed.
  const policyColumns = db.prepare("PRAGMA table_info(policies)").all() as unknown as Array<{
    name: string;
  }>;
  if (!policyColumns.some((column) => column.name === "user_id")) {
    db.exec("ALTER TABLE policies ADD COLUMN user_id TEXT;");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_policies_user ON policies(user_id, created_at DESC);");

  dbHolder.db = db;
  dbHolder.dbPath = dbPath;
  return db;
}

export function closeDb(): void {
  if (dbHolder.db) {
    try {
      dbHolder.db.close();
    } catch {
      // ignore
    }
  }
  dbHolder.db = undefined;
  dbHolder.dbPath = undefined;
}

export function queryAll<T>(sql: string, ...params: DbParam[]): T[] {
  const statement = getDb().prepare(sql);
  return statement.all(...params) as unknown as T[];
}

export function queryOne<T>(sql: string, ...params: DbParam[]): T | undefined {
  const statement = getDb().prepare(sql);
  return statement.get(...params) as unknown as T | undefined;
}

export function execute(
  sql: string,
  ...params: DbParam[]
): { changes: number; lastInsertRowid: number | bigint } {
  const statement = getDb().prepare(sql);
  const result = statement.run(...params);
  return {
    changes: Number(result.changes),
    lastInsertRowid: result.lastInsertRowid,
  };
}

export function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw error;
  }
}
