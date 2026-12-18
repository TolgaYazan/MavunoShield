import { randomBytes, randomUUID } from "node:crypto";
import { createHoldSecret, generatePolicyId } from "./crypto";
import { execute, queryAll, queryOne, withTransaction, type DbParam } from "./db";
import { ConflictError, NotFoundError, ValidationError } from "./errors";
import { formatRusd, formatKes } from "./format";
import { calculateQuote, COVER_MAX_KES, COVER_MIN_KES } from "./pricing";
import type {
  DashboardData,
  EventLevel,
  LedgerEntry,
  Policy,
  PolicyDetails,
  PolicyEvent,
  PolicyStatus,
} from "./types";
import { findWard, isValidCrop } from "./wards";

interface PolicyRow {
  id: string;
  user_id: string | null;
  farmer_name: string;
  farmer_phone: string | null;
  county: string;
  ward: string;
  latitude: number;
  longitude: number;
  crop: string;
  cover_kes: number;
  premium_kes: number;
  risk_multiplier: number;
  cover_rusd_base: string;
  premium_rusd_base: string;
  fx_rate: number;
  threshold_mm: number;
  window_days: number;
  status: PolicyStatus;
  verdict: Policy["verdict"];
  verdict_mode: Policy["verdictMode"];
  rainfall_mm: number | null;
  verdict_note: string | null;
  premium_payment_hash: string | null;
  hold_payment_hash: string | null;
  payout_payment_hash: string | null;
  created_at: string;
  activated_at: string | null;
  settled_at: string | null;
  updated_at: string;
}

interface EventRow {
  id: string;
  policy_id: string;
  at: string;
  type: string;
  title: string;
  detail: string | null;
  fiber_ref: string | null;
  level: EventLevel;
  metadata: string | null;
}

interface LedgerRow {
  id: string;
  policy_id: string | null;
  kind: string;
  direction: "in" | "out";
  amount_base: string;
  asset: string;
  payment_hash: string | null;
  method: string | null;
  status: string;
  counterparty: string | null;
  memo: string | null;
  created_at: string;
}

interface SecretRow {
  policy_id: string;
  preimage: string;
  payment_hash: string;
  hold_invoice: string | null;
  created_at: string;
}

export interface PolicySecret {
  policyId: string;
  preimage: string;
  paymentHash: string;
  holdInvoice: string | null;
}

function mapPolicy(row: PolicyRow): Policy {
  return {
    id: row.id,
    userId: row.user_id,
    farmerName: row.farmer_name,
    farmerPhone: row.farmer_phone,
    county: row.county,
    ward: row.ward,
    latitude: row.latitude,
    longitude: row.longitude,
    crop: row.crop,
    coverKes: row.cover_kes,
    premiumKes: row.premium_kes,
    riskMultiplier: row.risk_multiplier,
    coverRusdBase: String(row.cover_rusd_base),
    premiumRusdBase: String(row.premium_rusd_base),
    fxRate: row.fx_rate,
    thresholdMm: row.threshold_mm,
    windowDays: row.window_days,
    status: row.status,
    verdict: row.verdict,
    verdictMode: row.verdict_mode,
    rainfallMm: row.rainfall_mm,
    verdictNote: row.verdict_note,
    premiumPaymentHash: row.premium_payment_hash,
    holdPaymentHash: row.hold_payment_hash,
    payoutPaymentHash: row.payout_payment_hash,
    createdAt: row.created_at,
    activatedAt: row.activated_at,
    settledAt: row.settled_at,
    updatedAt: row.updated_at,
  };
}

function parseMetadata(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function mapEvent(row: EventRow): PolicyEvent {
  return {
    id: row.id,
    policyId: row.policy_id,
    at: row.at,
    type: row.type,
    title: row.title,
    detail: row.detail,
    fiberRef: row.fiber_ref,
    level: row.level,
    metadata: parseMetadata(row.metadata),
  };
}

function mapLedger(row: LedgerRow): LedgerEntry {
  return {
    id: row.id,
    policyId: row.policy_id,
    kind: row.kind,
    direction: row.direction,
    amountBase: String(row.amount_base),
    asset: row.asset,
    paymentHash: row.payment_hash,
    method: row.method,
    status: row.status,
    counterparty: row.counterparty,
    memo: row.memo,
    createdAt: row.created_at,
  };
}

export function getPolicy(id: string): Policy | undefined {
  const row = queryOne<PolicyRow>("SELECT * FROM policies WHERE id = ?", id);
  return row ? mapPolicy(row) : undefined;
}

export function requirePolicy(id: string): Policy {
  const policy = getPolicy(id);
  if (!policy) throw new NotFoundError(`Policy ${id} was not found`);
  return policy;
}

export function listPolicies(
  options: { statuses?: PolicyStatus[]; limit?: number; userId?: string } = {},
): Policy[] {
  const rows = options.userId
    ? queryAll<PolicyRow>(
        "SELECT * FROM policies WHERE user_id = ? ORDER BY created_at DESC, rowid DESC",
        options.userId,
      )
    : queryAll<PolicyRow>("SELECT * FROM policies ORDER BY created_at DESC, rowid DESC");
  let policies = rows.map(mapPolicy);
  if (options.statuses && options.statuses.length > 0) {
    const allowed = new Set(options.statuses);
    policies = policies.filter((policy) => allowed.has(policy.status));
  }
  if (options.limit) policies = policies.slice(0, options.limit);
  return policies;
}

export function getPolicySecret(policyId: string): PolicySecret | undefined {
  const row = queryOne<SecretRow>("SELECT * FROM policy_secrets WHERE policy_id = ?", policyId);
  if (!row) return undefined;
  return {
    policyId: row.policy_id,
    preimage: row.preimage,
    paymentHash: row.payment_hash,
    holdInvoice: row.hold_invoice,
  };
}

export function saveHoldInvoice(policyId: string, invoiceAddress: string): void {
  execute("UPDATE policy_secrets SET hold_invoice = ? WHERE policy_id = ?", invoiceAddress, policyId);
}

export function recordEvent(
  policyId: string,
  input: {
    type: string;
    title: string;
    detail?: string | null;
    fiberRef?: string | null;
    level?: EventLevel;
    metadata?: Record<string, unknown> | null;
    at?: string;
  },
): PolicyEvent {
  const event: PolicyEvent = {
    id: `evt_${randomUUID()}`,
    policyId,
    at: input.at ?? new Date().toISOString(),
    type: input.type,
    title: input.title,
    detail: input.detail ?? null,
    fiberRef: input.fiberRef ?? null,
    level: input.level ?? "info",
    metadata: input.metadata ?? null,
  };
  execute(
    `INSERT INTO policy_events (id, policy_id, at, type, title, detail, fiber_ref, level, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    event.id,
    event.policyId,
    event.at,
    event.type,
    event.title,
    event.detail,
    event.fiberRef,
    event.level,
    event.metadata ? JSON.stringify(event.metadata) : null,
  );
  return event;
}

export function listEvents(policyId: string): PolicyEvent[] {
  const rows = queryAll<EventRow>(
    "SELECT * FROM policy_events WHERE policy_id = ? ORDER BY at ASC, rowid ASC",
    policyId,
  );
  return rows.map(mapEvent);
}

export function listRecentEvents(limit = 12, userId?: string): PolicyEvent[] {
  const rows = userId
    ? queryAll<EventRow>(
        `SELECT pe.* FROM policy_events pe
           INNER JOIN policies p ON p.id = pe.policy_id
          WHERE p.user_id = ?
          ORDER BY pe.at DESC, pe.rowid DESC
          LIMIT ?`,
        userId,
        limit,
      )
    : queryAll<EventRow>(
        "SELECT * FROM policy_events ORDER BY at DESC, rowid DESC LIMIT ?",
        limit,
      );
  return rows.map(mapEvent);
}

export function addLedgerEntry(input: {
  policyId: string | null;
  kind: string;
  direction: "in" | "out";
  amountBase: string | bigint;
  paymentHash?: string | null;
  method?: string | null;
  status?: string;
  counterparty?: string | null;
  memo?: string | null;
  asset?: string;
  createdAt?: string;
}): LedgerEntry {
  const entry: LedgerEntry = {
    id: `tx_${randomUUID()}`,
    policyId: input.policyId,
    kind: input.kind,
    direction: input.direction,
    amountBase: input.amountBase.toString(),
    asset: input.asset ?? "RUSD",
    paymentHash: input.paymentHash ?? null,
    method: input.method ?? null,
    status: input.status ?? "settled",
    counterparty: input.counterparty ?? null,
    memo: input.memo ?? null,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  execute(
    `INSERT INTO ledger_entries
      (id, policy_id, kind, direction, amount_base, asset, payment_hash, method, status, counterparty, memo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.id,
    entry.policyId,
    entry.kind,
    entry.direction,
    entry.amountBase,
    entry.asset,
    entry.paymentHash,
    entry.method,
    entry.status,
    entry.counterparty,
    entry.memo,
    entry.createdAt,
  );
  return entry;
}

export function listLedger(
  options: { limit?: number; policyId?: string; userId?: string } = {},
): LedgerEntry[] {
  const limit = options.limit ?? 100;
  if (options.policyId) {
    const rows = queryAll<LedgerRow>(
      "SELECT * FROM ledger_entries WHERE policy_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
      options.policyId,
      limit,
    );
    return rows.map(mapLedger);
  }
  if (options.userId) {
    const rows = queryAll<LedgerRow>(
      `SELECT le.* FROM ledger_entries le
         INNER JOIN policies p ON p.id = le.policy_id
        WHERE p.user_id = ?
        ORDER BY le.created_at DESC, le.rowid DESC
        LIMIT ?`,
      options.userId,
      limit,
    );
    return rows.map(mapLedger);
  }
  const rows = queryAll<LedgerRow>(
    "SELECT * FROM ledger_entries ORDER BY created_at DESC, rowid DESC LIMIT ?",
    limit,
  );
  return rows.map(mapLedger);
}

export type PolicyPatch = Partial<{
  status: PolicyStatus;
  verdict: Policy["verdict"];
  verdictMode: Policy["verdictMode"];
  rainfallMm: number | null;
  verdictNote: string | null;
  premiumPaymentHash: string | null;
  holdPaymentHash: string | null;
  payoutPaymentHash: string | null;
  activatedAt: string | null;
  settledAt: string | null;
}>;

const PATCH_COLUMNS: Record<keyof PolicyPatch, string> = {
  status: "status",
  verdict: "verdict",
  verdictMode: "verdict_mode",
  rainfallMm: "rainfall_mm",
  verdictNote: "verdict_note",
  premiumPaymentHash: "premium_payment_hash",
  holdPaymentHash: "hold_payment_hash",
  payoutPaymentHash: "payout_payment_hash",
  activatedAt: "activated_at",
  settledAt: "settled_at",
};

export function updatePolicy(id: string, patch: PolicyPatch): Policy {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as Array<
    [keyof PolicyPatch, string | number | null]
  >;
  const now = new Date().toISOString();
  const setClauses = [...entries.map(([key]) => `${PATCH_COLUMNS[key]} = ?`), "updated_at = ?"];
  const params: DbParam[] = [...entries.map(([, value]) => value), now, id];
  execute(`UPDATE policies SET ${setClauses.join(", ")} WHERE id = ?`, ...params);
  return requirePolicy(id);
}

/** Atomically moves a QUOTED policy into ACTIVATING; returns false if already claimed. */
export function claimQuoteForActivation(id: string): boolean {
  const now = new Date().toISOString();
  const result = execute(
    "UPDATE policies SET status = 'ACTIVATING', updated_at = ? WHERE id = ? AND status = 'QUOTED'",
    now,
    id,
  );
  return result.changes === 1;
}

export interface CreatePolicyInput {
  userId: string;
  farmerName: string;
  farmerPhone?: string | null;
  county: string;
  ward: string;
  crop: string;
  coverKes: number;
}

export function createQuotedPolicy(input: CreatePolicyInput): Policy {
  if (!queryOne<{ id: string }>("SELECT id FROM users WHERE id = ?", input.userId)) {
    throw new ValidationError("Sign in to create a cover");
  }
  const farmerName = input.farmerName.trim();
  if (farmerName.length < 2) throw new ValidationError("Farmer name is required");
  if (farmerName.length > 80) throw new ValidationError("Farmer name is too long");
  const ward = findWard(input.county, input.ward);
  if (!ward) throw new ValidationError("Select a supported Phase 1 county and ward");
  if (!isValidCrop(input.crop)) throw new ValidationError("Select a supported crop");
  if (!Number.isFinite(input.coverKes) || input.coverKes < COVER_MIN_KES || input.coverKes > COVER_MAX_KES) {
    throw new ValidationError(`Cover must be between KES ${COVER_MIN_KES} and KES ${COVER_MAX_KES}`);
  }
  const roundedCover = Math.round(input.coverKes);
  const phone = input.farmerPhone?.trim() ? input.farmerPhone.trim().slice(0, 32) : null;
  const quote = calculateQuote({
    county: ward.county,
    ward: ward.ward,
    crop: input.crop,
    coverKes: roundedCover,
    riskMultiplier: ward.riskMultiplier,
    thresholdMm: 15,
    windowDays: 30,
  });
  const secret = createHoldSecret();
  const now = new Date().toISOString();

  return withTransaction(() => {
    let id = generatePolicyId();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const existing = queryOne<{ id: string }>("SELECT id FROM policies WHERE id = ?", id);
      if (!existing) break;
      id = generatePolicyId();
    }
    if (queryOne<{ id: string }>("SELECT id FROM policies WHERE id = ?", id)) {
      id = `MS-${randomBytes(4).toString("hex").toUpperCase()}`;
    }

    execute(
      `INSERT INTO policies (
        id, user_id, farmer_name, farmer_phone, county, ward, latitude, longitude, crop,
        cover_kes, premium_kes, risk_multiplier, cover_rusd_base, premium_rusd_base,
        fx_rate, threshold_mm, window_days, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUOTED', ?, ?)`,
      id,
      input.userId,
      farmerName,
      phone,
      ward.county,
      ward.ward,
      ward.latitude,
      ward.longitude,
      input.crop,
      quote.coverKes,
      quote.premiumKes,
      quote.riskMultiplier,
      quote.coverRusdBase,
      quote.premiumRusdBase,
      quote.fxRate,
      quote.thresholdMm,
      quote.windowDays,
      now,
      now,
    );
    execute(
      `INSERT INTO policy_secrets (policy_id, preimage, payment_hash, hold_invoice, created_at)
       VALUES (?, ?, ?, NULL, ?)`,
      id,
      secret.preimage,
      secret.paymentHash,
      now,
    );
    recordEvent(id, {
      type: "quote_created",
      title: "Quote created",
      detail: `${formatKes(quote.premiumKes)} premium for ${formatKes(quote.coverKes)} cover in ${ward.ward}, ${ward.county}. Trigger: under ${quote.thresholdMm} mm rainfall over ${quote.windowDays} days.`,
      level: "info",
      metadata: {
        coverRusdBase: quote.coverRusdBase,
        premiumRusdBase: quote.premiumRusdBase,
        fxRate: quote.fxRate,
        riskMultiplier: quote.riskMultiplier,
        coverRusdDisplay: formatRusd(quote.coverRusdBase),
        premiumRusdDisplay: formatRusd(quote.premiumRusdBase),
      },
    });
    return requirePolicy(id);
  });
}

export function getPolicyDetails(id: string, userId?: string): PolicyDetails | null {
  const policy = getPolicy(id);
  if (!policy) return null;
  if (userId && policy.userId !== userId) return null;
  return {
    policy,
    events: listEvents(id),
    ledger: listLedger({ policyId: id, limit: 50 }),
  };
}

export function getDashboardData(userId: string): DashboardData {
  const policies = listPolicies({ userId });
  const activeCandidates = policies.filter((policy) => policy.status === "LOCKED");
  const activating = policies.filter((policy) => policy.status === "ACTIVATING");
  const activePolicy = activeCandidates[0] ?? activating[0] ?? policies[0] ?? null;

  const paidOut = policies.filter((policy) => policy.status === "PAID_OUT");
  const paidOutBase = paidOut.reduce((sum, policy) => sum + BigInt(policy.coverRusdBase), 0n);
  const activeLocked = policies.filter((policy) => policy.status === "LOCKED");
  const coverAtRiskKes = activeLocked.reduce((sum, policy) => sum + policy.coverKes, 0);
  const premiumCollectedStatuses = new Set<PolicyStatus>([
    "LOCKED",
    "PAID_OUT",
    "RETURNED",
    "REFUND_PENDING",
    "EXPIRED",
  ]);
  const totalPremiumKes = policies
    .filter((policy) => premiumCollectedStatuses.has(policy.status))
    .reduce((sum, policy) => sum + policy.premiumKes, 0);

  return {
    policies,
    activePolicy,
    events: listRecentEvents(10, userId),
    stats: {
      totalPolicies: policies.length,
      activePolicies: activeLocked.length,
      settledPolicies: paidOut.length,
      paidOutBase: paidOutBase.toString(),
      coverAtRiskKes,
      totalPremiumKes,
    },
  };
}

/** Deletes all app data. Used by the demo reset CLI; never exposed over HTTP. */
export function clearAllData(): void {
  withTransaction(() => {
    execute("DELETE FROM ledger_entries");
    execute("DELETE FROM policy_events");
    execute("DELETE FROM policy_secrets");
    execute("DELETE FROM policies");
  });
}

export function assertPolicyStatus(policy: Policy, allowed: PolicyStatus[], action: string): void {
  if (!allowed.includes(policy.status)) {
    throw new ConflictError(
      `Cannot ${action}: policy ${policy.id} is ${policy.status}, expected ${allowed.join(" or ")}.`,
    );
  }
}
