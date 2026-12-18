import { AppError, ConflictError, ValidationError, errorMessage } from "../errors";
import { sha256Hex } from "../crypto";
import { formatRusd } from "../format";
import {
  addLedgerEntry,
  claimQuoteForActivation,
  getPolicy,
  getPolicySecret,
  listEvents,
  listLedger,
  recordEvent,
  requirePolicy,
  saveHoldInvoice,
  updatePolicy,
} from "../policies";
import type { EvaluationResult, Policy } from "../types";
import {
  fetchHistoricalRainfall,
  fetchLiveRainfall,
  isValidDateString,
} from "../oracle/open-meteo";
import { decideVerdict, type VerdictAssessment, type VerdictMode } from "../oracle/verdict";
import {
  RUSD_TYPE_SCRIPT,
  getFarmerClient,
  getPoolClient,
  type FiberClient,
  type FiberNodeInfo,
  type GetInvoiceResult,
  type SendPaymentResult,
} from "./client";
import { getFiberStatus } from "./status";

/**
 * v0.10.1 caps a held TLC's final expiry delta at 14 days, so a literal
 * 30-day hold is not possible. The insurance window is shown as a 30-day demo
 * window; the on-node hold is valid for up to 7 days. Settle or cancel during
 * the demo before the hold expires.
 */
export const HOLD_VALIDITY_DAYS = 7;
export const HOLD_INVOICE_EXPIRY_SECONDS = HOLD_VALIDITY_DAYS * 24 * 60 * 60;
export const HOLD_FINAL_EXPIRY_DELTA_MS = HOLD_VALIDITY_DAYS * 24 * 60 * 60 * 1000;

const PAYMENT_WAIT_TIMEOUT_MS = 35_000;
const ESCROW_WAIT_TIMEOUT_MS = 35_000;
const POLL_INTERVAL_MS = 600;

export class PolicyActivationError extends AppError {
  readonly policyId: string;
  readonly refunded: boolean;

  constructor(message: string, policyId: string, refunded: boolean) {
    super(message, { statusCode: 422, code: "POLICY_ACTIVATION_FAILED" });
    this.policyId = policyId;
    this.refunded = refunded;
  }
}

const lockHost = globalThis as typeof globalThis & {
  __mavunoPolicyLocks?: Map<string, Promise<void>>;
};

async function withPolicyLock<T>(policyId: string, fn: () => Promise<T>): Promise<T> {
  const locks = (lockHost.__mavunoPolicyLocks ??= new Map<string, Promise<void>>());
  const previous = locks.get(policyId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(
    () => gate,
    () => gate,
  );
  locks.set(policyId, queued);
  await previous.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(policyId) === queued) locks.delete(policyId);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normPubkey(value: string | null | undefined): string {
  return (value ?? "").replace(/^0x/i, "").toLowerCase();
}

function localPeerAddress(info: FiberNodeInfo, fallbackPort: number): string {
  return info.addresses?.find((address) => address.includes("127.0.0.1")) ?? `/ip4/127.0.0.1/tcp/${fallbackPort}`;
}

/**
 * Local FNN nodes can lose their direct peer connection after a network
 * hiccup while channels stay ChannelReady. Routing then fails with
 * "max outbound liquidity 0", so reconnect the two local peers (best-effort)
 * before sending payments or settling/cancelling a held invoice.
 */
async function ensureLocalPeerLinks(): Promise<void> {
  const pool = getPoolClient();
  const farmer = getFarmerClient();
  const [poolInfo, farmerInfo] = await Promise.all([pool.getNodeInfo(), farmer.getNodeInfo()]);
  const poolPubkey = normPubkey(poolInfo.pubkey);
  const farmerPubkey = normPubkey(farmerInfo.pubkey);
  if (!poolPubkey || !farmerPubkey) return;

  const poolPeers = await pool.listPeers();
  if (!poolPeers.some((peer) => normPubkey(peer.pubkey) === farmerPubkey)) {
    await pool.connectPeer({
      pubkey: farmerInfo.pubkey,
      address: localPeerAddress(farmerInfo, 8238),
      save: true,
    });
  }
  const farmerPeers = await farmer.listPeers();
  if (!farmerPeers.some((peer) => normPubkey(peer.pubkey) === poolPubkey)) {
    await farmer.connectPeer({
      pubkey: poolInfo.pubkey,
      address: localPeerAddress(poolInfo, 8228),
      save: true,
    });
  }
}

function errorDetail(error: unknown): string {
  const message = errorMessage(error);
  return message.length > 400 ? `${message.slice(0, 397)}...` : message;
}

async function waitForPaymentTerminal(
  client: FiberClient,
  paymentHash: string,
  timeoutMs: number,
  initial?: SendPaymentResult,
): Promise<SendPaymentResult> {
  const deadline = Date.now() + timeoutMs;
  let last: SendPaymentResult | null = initial ?? null;
  while (Date.now() < deadline) {
    try {
      last = await client.getPayment(paymentHash);
    } catch (error) {
      if (!initial) throw error;
    }
    if (last?.status === "Success" || last?.status === "Failed") return last;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new AppError(
    `Timed out waiting for Fiber payment ${paymentHash.slice(0, 12)}… (last status: ${last?.status ?? "unknown"}).`,
    { statusCode: 504, code: "FIBER_PAYMENT_TIMEOUT" },
  );
}

async function waitForInvoice(
  client: FiberClient,
  paymentHash: string,
  predicate: (invoice: GetInvoiceResult) => boolean,
  timeoutMs: number,
): Promise<GetInvoiceResult> {
  const deadline = Date.now() + timeoutMs;
  let last: GetInvoiceResult | null = null;
  while (Date.now() < deadline) {
    last = await client.getInvoice(paymentHash);
    if (predicate(last)) return last;
    // A hold invoice that was cancelled, expired or already paid will never
    // reach the awaited state; return so callers can report the real status.
    if (["Cancelled", "Expired", "Paid"].includes(last.status)) return last;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new AppError(
    `Timed out waiting for hold invoice ${paymentHash.slice(0, 12)}… (last status: ${last?.status ?? "unknown"}).`,
    { statusCode: 504, code: "FIBER_INVOICE_TIMEOUT" },
  );
}

function finalPolicyStatuses(): Policy["status"][] {
  return ["LOCKED", "PAID_OUT", "RETURNED", "EXPIRED"];
}

/**
 * Activates a QUOTED policy with real Fiber rails:
 *   1. Farmer node pays the premium to the pool node (keysend over private channel).
 *   2. Farmer node creates a sha256 hold invoice for the payout amount.
 *   3. Pool node pays the hold invoice; the TLC is held (invoice Received).
 *
 * If the payout lock fails after the premium settled, the pool refunds the
 * premium to the farmer node with another real Fiber keysend payment.
 */
export async function activatePolicy(policyId: string): Promise<Policy> {
  return withPolicyLock(policyId, async () => {
    const policy = requirePolicy(policyId);
    if (finalPolicyStatuses().includes(policy.status)) return policy;
    if (policy.status !== "QUOTED") {
      throw new ConflictError(
        `Policy ${policy.id} is ${policy.status}; request a new quote to try again.`,
      );
    }
    const secret = getPolicySecret(policyId);
    if (!secret) throw new AppError("Policy secret material is missing.");

    recordEvent(policyId, {
      type: "activation_started",
      title: "Activation started",
      detail: "Checking the local Fiber nodes and private RUSD channels before moving any funds.",
      level: "info",
    });

    if (!claimQuoteForActivation(policyId)) {
      const latest = requirePolicy(policyId);
      if (finalPolicyStatuses().includes(latest.status)) return latest;
      throw new ConflictError(`Policy ${policyId} is already being activated.`);
    }

    const farmer = getFarmerClient();
    const pool = getPoolClient();
    let premiumPaid = false;
    let holdInvoiceCreated = false;
    let failureMessage = "Unknown activation error";

    try {
      const status = await getFiberStatus();
      if (!status.online) {
        throw new AppError(
          `Fiber nodes are not both reachable. ${status.notes.join(" ")}`.trim(),
          { statusCode: 503 },
        );
      }
      if (!status.payoutChannelReady || !status.premiumChannelReady) {
        throw new ConflictError(
          status.notes.join(" ") || "Private RUSD channels are not ready. Run npm run fiber:bootstrap.",
        );
      }
      if (BigInt(status.premiumCapacityBase) < BigInt(policy.premiumRusdBase)) {
        throw new ConflictError(
          `Farmer's RUSD premium capacity is too low: need ${formatRusd(policy.premiumRusdBase)}, available ${formatRusd(status.premiumCapacityBase)}.`,
        );
      }
      if (BigInt(status.payoutLiquidityBase) < BigInt(policy.coverRusdBase)) {
        throw new ConflictError(
          `Pool payout liquidity is too low: need ${formatRusd(policy.coverRusdBase)}, available ${formatRusd(status.payoutLiquidityBase)}.`,
        );
      }
      if (!status.pool.pubkey || !status.farmer.pubkey) {
        throw new AppError("Fiber node public keys are unavailable.", { statusCode: 503 });
      }

      // Local peers may have dropped while channels stayed READY; reconnect before paying.
      try {
        await ensureLocalPeerLinks();
      } catch {
        // Best-effort: the payment call below reports any remaining connectivity error.
      }

      // 1. Premium: farmer -> pool keysend over the private premium channel.
      const premiumPay = await farmer.sendPayment({
        target_pubkey: status.pool.pubkey,
        amount: BigInt(policy.premiumRusdBase),
        keysend: true,
        udt_type_script: RUSD_TYPE_SCRIPT,
      });
      const premiumHash = premiumPay.payment_hash;
      recordEvent(policyId, {
        type: "premium_sent",
        title: "Premium payment submitted",
        detail: `Farmer node is sending ${formatRusd(policy.premiumRusdBase)} to the pool node as a Fiber keysend payment.`,
        fiberRef: premiumHash,
        level: "info",
        metadata: { amountBase: policy.premiumRusdBase, initialStatus: premiumPay.status },
      });

      const premiumFinal = await waitForPaymentTerminal(
        farmer,
        premiumHash,
        PAYMENT_WAIT_TIMEOUT_MS,
        premiumPay,
      );
      if (premiumFinal.status !== "Success") {
        throw new AppError(
          `Premium payment ${premiumFinal.status.toLowerCase()}: ${premiumFinal.failed_error ?? "no reason returned by FNN"}`,
          { statusCode: 502 },
        );
      }
      premiumPaid = true;
      updatePolicy(policyId, { premiumPaymentHash: premiumHash });
      addLedgerEntry({
        policyId,
        kind: "premium_payment",
        direction: "out",
        amountBase: policy.premiumRusdBase,
        paymentHash: premiumHash,
        method: "keysend",
        counterparty: "MavunoShield pool node",
        memo: `Premium • ${policy.ward}, ${policy.county}`,
      });
      recordEvent(policyId, {
        type: "premium_paid",
        title: "Premium received by pool",
        detail: `${formatRusd(policy.premiumRusdBase)} settled from the farmer node to the pool node over the private farmer → pool RUSD channel.`,
        fiberRef: premiumHash,
        level: "success",
        metadata: { amountBase: policy.premiumRusdBase, feeBase: premiumFinal.fee ?? "0x0" },
      });

      // 2. Hold invoice: created on the farmer (payee) node with hash only.
      const invoice = await farmer.newInvoice({
        amount: BigInt(policy.coverRusdBase),
        currency: "Fibt",
        payment_hash: secret.paymentHash,
        hash_algorithm: "sha256",
        expirySeconds: HOLD_INVOICE_EXPIRY_SECONDS,
        finalExpiryDeltaMs: HOLD_FINAL_EXPIRY_DELTA_MS,
        udt_type_script: RUSD_TYPE_SCRIPT,
        description: `MavunoShield drought cover ${policy.id} • ${policy.ward}`,
      });
      holdInvoiceCreated = true;
      saveHoldInvoice(policyId, invoice.invoice_address);
      updatePolicy(policyId, { holdPaymentHash: secret.paymentHash });
      recordEvent(policyId, {
        type: "hold_invoice_created",
        title: "Payout hold invoice created",
        detail: `Farmer node created a sha256 hold invoice for ${formatRusd(policy.coverRusdBase)}. Only the payment hash went on-node; the oracle keeps the preimage separately. Hold valid for ${HOLD_VALIDITY_DAYS} days.`,
        fiberRef: secret.paymentHash,
        level: "info",
        metadata: {
          amountBase: policy.coverRusdBase,
          hashAlgorithm: "sha256",
          expirySeconds: HOLD_INVOICE_EXPIRY_SECONDS,
          finalExpiryDeltaMs: HOLD_FINAL_EXPIRY_DELTA_MS,
        },
      });

      // 3. Pool pays the hold invoice; farmer's node accepts and holds the TLC.
      const lockPay = await pool.sendPayment({ invoice: invoice.invoice_address });
      recordEvent(policyId, {
        type: "payout_lock_submitted",
        title: "Payout escrow submitted",
        detail: `Pool node submitted ${formatRusd(policy.coverRusdBase)} to the hold invoice over the private pool → farmer RUSD channel.`,
        fiberRef: secret.paymentHash,
        level: "info",
        metadata: { poolPaymentHash: lockPay.payment_hash, initialStatus: lockPay.status },
      });

      const held = await waitForInvoice(
        farmer,
        secret.paymentHash,
        (current) => current.status === "Received" || current.status === "Paid",
        ESCROW_WAIT_TIMEOUT_MS,
      );
      if (held.status !== "Received" && held.status !== "Paid") {
        throw new AppError(
          `Payout hold was not accepted (invoice status: ${held.status}).`,
          { statusCode: 502 },
        );
      }

      const now = new Date().toISOString();
      const active = updatePolicy(policyId, {
        status: "LOCKED",
        activatedAt: now,
        holdPaymentHash: secret.paymentHash,
      });
      recordEvent(policyId, {
        type: "payout_locked",
        title: "Cover active — payout locked in HTLC",
        detail: `${formatRusd(policy.coverRusdBase)} is held on the farmer node in a Fiber hold invoice (status: ${held.status}). It can only be settled with the oracle's preimage, or cancelled to return the funds to the pool.`,
        fiberRef: secret.paymentHash,
        level: "success",
        metadata: {
          amountBase: policy.coverRusdBase,
          invoiceStatus: held.status,
          poolPaymentHash: lockPay.payment_hash,
          poolPaymentStatus: lockPay.status,
        },
      });
      return active;
    } catch (error) {
      failureMessage = errorDetail(error);
      recordEvent(policyId, {
        type: "activation_failed",
        title: "Activation failed",
        detail: failureMessage,
        level: "error",
      });

      // Best-effort release of any held funds on the hold invoice.
      if (holdInvoiceCreated) {
        try {
          const invoiceNow = await farmer.getInvoice(secret.paymentHash);
          if (invoiceNow.status === "Open" || invoiceNow.status === "Received") {
            await farmer.cancelInvoice(secret.paymentHash);
            recordEvent(policyId, {
              type: "hold_cancelled_on_failure",
              title: "Held payout cancelled",
              detail: "The hold invoice was cancelled so no payout escrow remains locked.",
              fiberRef: secret.paymentHash,
              level: "warning",
            });
          }
        } catch (cancelError) {
          recordEvent(policyId, {
            type: "hold_cancel_failed",
            title: "Could not cancel hold invoice automatically",
            detail: errorDetail(cancelError),
            fiberRef: secret.paymentHash,
            level: "warning",
          });
        }
      }

      if (premiumPaid) {
        // Compensate: return the premium from pool -> farmer via keysend.
        let refunded = false;
        try {
          const status = await getFiberStatus();
          if (!status.farmer.pubkey) throw new AppError("Farmer pubkey unavailable for refund.");
          const refund = await pool.sendPayment({
            target_pubkey: status.farmer.pubkey,
            amount: BigInt(policy.premiumRusdBase),
            keysend: true,
            udt_type_script: RUSD_TYPE_SCRIPT,
          });
          const refundFinal = await waitForPaymentTerminal(
            pool,
            refund.payment_hash,
            PAYMENT_WAIT_TIMEOUT_MS,
            refund,
          );
          if (refundFinal.status !== "Success") {
            throw new AppError(
              `Refund payment ${refundFinal.status.toLowerCase()}: ${refundFinal.failed_error ?? "no reason"}`,
              { statusCode: 502 },
            );
          }
          refunded = true;
          addLedgerEntry({
            policyId,
            kind: "premium_refund",
            direction: "in",
            amountBase: policy.premiumRusdBase,
            paymentHash: refund.payment_hash,
            method: "keysend",
            counterparty: "MavunoShield pool node",
            memo: `Premium refund • lock failed for ${policy.ward}`,
          });
          recordEvent(policyId, {
            type: "premium_refunded",
            title: "Premium refunded via Fiber",
            detail: `${formatRusd(policy.premiumRusdBase)} was returned from the pool node to the farmer node by keysend.`,
            fiberRef: refund.payment_hash,
            level: "success",
            metadata: { amountBase: policy.premiumRusdBase },
          });
        } catch (refundError) {
          recordEvent(policyId, {
            type: "refund_failed",
            title: "Premium refund needs manual review",
            detail: `Automatic refund failed: ${errorDetail(refundError)}`,
            level: "error",
          });
        }

        if (refunded) {
          updatePolicy(policyId, { status: "REFUNDED" });
          throw new PolicyActivationError(
            `Activation failed: ${failureMessage} The premium was refunded to the farmer node.`,
            policyId,
            true,
          );
        }
        updatePolicy(policyId, { status: "REFUND_PENDING" });
        throw new PolicyActivationError(
          `Activation failed: ${failureMessage} The premium refund also failed and needs manual review.`,
          policyId,
          false,
        );
      }

      updatePolicy(policyId, { status: "ACTIVATION_FAILED" });
      throw new PolicyActivationError(`Activation failed: ${failureMessage}`, policyId, false);
    }
  });
}

export interface EvaluatePolicyInput {
  mode: VerdictMode;
  simulatedRainfallMm?: number;
  /** For historical replay: YYYY-MM-DD end date of the 30-day window. */
  endDate?: string;
}

function ensureLedgerPayout(policy: Policy, paymentHash: string): void {
  const existing = listLedger({ policyId: policy.id, limit: 50 });
  if (existing.some((entry) => entry.kind === "payout" && entry.paymentHash === paymentHash)) return;
  addLedgerEntry({
    policyId: policy.id,
    kind: "payout",
    direction: "in",
    amountBase: policy.coverRusdBase,
    paymentHash,
    method: "hold_invoice",
    counterparty: "MavunoShield pool node",
    memo: `Drought payout • ${policy.ward}, ${policy.county}`,
  });
}

async function computeAssessment(
  policy: Policy,
  input: EvaluatePolicyInput,
): Promise<VerdictAssessment> {
  if (input.mode === "simulated") {
    if (
      input.simulatedRainfallMm === undefined ||
      !Number.isFinite(input.simulatedRainfallMm) ||
      input.simulatedRainfallMm < 0 ||
      input.simulatedRainfallMm > 300
    ) {
      throw new ValidationError("Simulated rainfall must be a number between 0 and 300 mm.");
    }
    return decideVerdict({
      mode: "simulated",
      rainfallMm: input.simulatedRainfallMm,
      thresholdMm: policy.thresholdMm,
      windowDays: policy.windowDays,
    });
  }

  if (input.mode === "live") {
    const series = await fetchLiveRainfall(policy.latitude, policy.longitude, policy.windowDays);
    return decideVerdict({
      mode: "live",
      rainfallMm: series.totalMm,
      thresholdMm: policy.thresholdMm,
      windowDays: policy.windowDays,
    });
  }

  if (input.mode === "historical") {
    if (!input.endDate || !isValidDateString(input.endDate)) {
      throw new ValidationError("Historical replay needs an end date in YYYY-MM-DD format.");
    }
    const series = await fetchHistoricalRainfall(
      policy.latitude,
      policy.longitude,
      input.endDate,
      policy.windowDays,
    );
    return decideVerdict({
      mode: "historical",
      rainfallMm: series.totalMm,
      thresholdMm: policy.thresholdMm,
      windowDays: policy.windowDays,
    });
  }

  throw new ValidationError("Unsupported verdict mode.");
}

function assessmentMetadata(assessment: VerdictAssessment): Record<string, unknown> {
  return {
    mode: assessment.mode,
    kind: assessment.kind,
    drought: assessment.drought,
    rainfallMm: assessment.rainfallMm,
    thresholdMm: assessment.thresholdMm,
    windowDays: assessment.windowDays,
    simulated: assessment.simulated,
    sourceLabel: assessment.sourceLabel,
  };
}

/**
 * Applies a weather verdict to a LOCKED policy:
 *   - DROUGHT: reveals the preimage to the farmer node (settle_invoice) so the
 *     held HTLC pays out to the farmer.
 *   - NO_DROUGHT: cancels the hold invoice so escrow returns to the pool.
 *
 * Settlement is idempotent and reconciles from actual invoice state if a
 * previous call moved funds but failed before updating the database.
 */
export async function evaluatePolicy(
  policyId: string,
  input: EvaluatePolicyInput,
): Promise<EvaluationResult> {
  return withPolicyLock(policyId, async () => {
    const policy = requirePolicy(policyId);
    if (policy.status !== "LOCKED") {
      throw new ConflictError(
        `Policy ${policy.id} is ${policy.status}; only an active LOCKED policy can be evaluated.`,
      );
    }
    const secret = getPolicySecret(policyId);
    if (!secret) throw new AppError("Policy secret material is missing.");
    if (sha256Hex(secret.preimage) !== secret.paymentHash) {
      throw new AppError("Stored preimage does not match the hold invoice payment hash.");
    }
    if (policy.holdPaymentHash && policy.holdPaymentHash.toLowerCase() !== secret.paymentHash.toLowerCase()) {
      throw new AppError("Hold invoice hash does not match the policy's payment hash.");
    }

    const assessment = await computeAssessment(policy, input);
    const paymentHash = secret.paymentHash;
    const farmer = getFarmerClient();
    const pool = getPoolClient();

    try {
      await ensureLocalPeerLinks();
    } catch {
      // Best-effort so node-side invoice state can still be reconciled.
    }

    recordEvent(policyId, {
      type: "verdict_requested",
      title: "Weather verdict requested",
      detail: `${assessment.headline}: ${assessment.detail} Source: ${assessment.sourceLabel}.`,
      fiberRef: paymentHash,
      level: "info",
      metadata: assessmentMetadata(assessment),
    });

    const invoice = await farmer.getInvoice(paymentHash);
    const modeLabel = assessment.sourceLabel;

    // Reconcile if the node already reached a final state.
    if (invoice.status === "Paid") {
      if (!assessment.drought) {
        throw new ConflictError(
          "The hold invoice is already Paid; it cannot be cancelled. Inspect the policy timeline.",
        );
      }
      const settledAt = new Date().toISOString();
      ensureLedgerPayout(policy, paymentHash);
      const updated = updatePolicy(policyId, {
        status: "PAID_OUT",
        verdict: "DROUGHT",
        verdictMode: assessment.mode,
        rainfallMm: assessment.rainfallMm,
        verdictNote: assessment.sourceLabel,
        settledAt,
        payoutPaymentHash: paymentHash,
        holdPaymentHash: paymentHash,
      });
      recordEvent(policyId, {
        type: "payout_settled",
        title: "Drought payout settled on Fiber",
        detail: `${assessment.detail} Reconciled from node state: hold invoice is Paid and ${formatRusd(policy.coverRusdBase)} is in the farmer's Fiber wallet.`,
        fiberRef: paymentHash,
        level: "success",
        metadata: { ...assessmentMetadata(assessment), invoiceStatus: "Paid", reconciled: true },
      });
      return {
        policy: updated,
        events: listEvents(policyId),
        verdict: assessment,
        alreadyFinalized: true,
      };
    }
    if (invoice.status === "Cancelled") {
      if (assessment.drought) {
        throw new ConflictError(
          "The hold invoice is already Cancelled; no payout can be settled. Inspect the policy timeline.",
        );
      }
      const updated = updatePolicy(policyId, {
        status: "RETURNED",
        verdict: "NO_DROUGHT",
        verdictMode: assessment.mode,
        rainfallMm: assessment.rainfallMm,
        verdictNote: assessment.sourceLabel,
        settledAt: new Date().toISOString(),
      });
      recordEvent(policyId, {
        type: "hold_cancelled",
        title: "No drought — payout hold cancelled",
        detail: `${assessment.detail} Reconciled from node state: hold invoice is Cancelled and the payout escrow is back with the pool.`,
        fiberRef: paymentHash,
        level: "info",
        metadata: { ...assessmentMetadata(assessment), invoiceStatus: "Cancelled", reconciled: true },
      });
      return {
        policy: updated,
        events: listEvents(policyId),
        verdict: assessment,
        alreadyFinalized: true,
      };
    }
    if (invoice.status === "Expired") {
      const updated = updatePolicy(policyId, {
        status: "EXPIRED",
        verdictMode: assessment.mode,
        rainfallMm: assessment.rainfallMm,
        verdictNote: assessment.sourceLabel,
        settledAt: new Date().toISOString(),
      });
      recordEvent(policyId, {
        type: "hold_expired",
        title: "Hold invoice expired",
        detail: "The Fiber hold invoice expired before a verdict could settle or cancel it. No payout was moved.",
        fiberRef: paymentHash,
        level: "warning",
      });
      throw new ConflictError(
        `Hold invoice expired; policy marked EXPIRED. ${formatRusd(policy.coverRusdBase)} payout was not moved.`,
      );
    }
    if (invoice.status !== "Received") {
      throw new ConflictError(
        `Hold invoice is ${invoice.status}, not Received; payout escrow is not locked. No funds were moved.`,
      );
    }

    if (assessment.drought) {
      // Reveal the preimage to the farmer node. FNN validates sha256(preimage).
      await farmer.settleInvoice(paymentHash, secret.preimage);
      recordEvent(policyId, {
        type: "preimage_revealed",
        title: "Preimage revealed to farmer node",
        detail: "The oracle submitted the sha256 preimage to the farmer node (settle_invoice). Fiber uses it to claim the held HTLC from the pool's payout escrow.",
        fiberRef: paymentHash,
        level: "info",
        metadata: { mode: assessment.mode, simulated: assessment.simulated },
      });

      const paidInvoice = await waitForInvoice(
        farmer,
        paymentHash,
        (current) => current.status === "Paid",
        ESCROW_WAIT_TIMEOUT_MS,
      );
      if (paidInvoice.status !== "Paid") {
        throw new ConflictError(
          `Hold invoice did not settle (status: ${paidInvoice.status}). No payout was recorded.`,
        );
      }

      let poolPaymentStatus = "unknown";
      try {
        const poolPayment = await waitForPaymentTerminal(pool, paymentHash, 15_000);
        poolPaymentStatus = poolPayment.status;
      } catch {
        // The invoice is Paid, which is the authoritative settlement signal.
        poolPaymentStatus = "awaiting-node-update";
      }

      const settledAt = new Date().toISOString();
      ensureLedgerPayout(policy, paymentHash);
      const updated = updatePolicy(policyId, {
        status: "PAID_OUT",
        verdict: "DROUGHT",
        verdictMode: assessment.mode,
        rainfallMm: assessment.rainfallMm,
        verdictNote: modeLabel,
        settledAt,
        payoutPaymentHash: paymentHash,
        holdPaymentHash: paymentHash,
      });
      recordEvent(policyId, {
        type: "payout_settled",
        title: "Drought payout settled on Fiber",
        detail: `${assessment.detail} Hold invoice status: Paid. ${formatRusd(policy.coverRusdBase)} moved from the pool's payout escrow into the farmer's Fiber wallet.`,
        fiberRef: paymentHash,
        level: "success",
        metadata: {
          ...assessmentMetadata(assessment),
          invoiceStatus: "Paid",
          poolPaymentStatus,
        },
      });
      return {
        policy: updated,
        events: listEvents(policyId),
        verdict: assessment,
        alreadyFinalized: false,
      };
    }

    // No drought: cancel the hold invoice so the escrow returns to the pool.
    await farmer.cancelInvoice(paymentHash);
    const cancelled = await waitForInvoice(
      farmer,
      paymentHash,
      (current) => current.status === "Cancelled",
      ESCROW_WAIT_TIMEOUT_MS,
    );
    if (cancelled.status !== "Cancelled" && cancelled.status !== "Expired") {
      throw new ConflictError(
        `Hold invoice could not be cancelled (status: ${cancelled.status}). No payout was recorded.`,
      );
    }

    let poolPaymentStatus = "unknown";
    try {
      const poolPayment = await waitForPaymentTerminal(pool, paymentHash, 15_000);
      poolPaymentStatus = poolPayment.status;
    } catch {
      poolPaymentStatus = "awaiting-node-update";
    }

    const updated = updatePolicy(policyId, {
      status: "RETURNED",
      verdict: "NO_DROUGHT",
      verdictMode: assessment.mode,
      rainfallMm: assessment.rainfallMm,
      verdictNote: modeLabel,
      settledAt: new Date().toISOString(),
      holdPaymentHash: paymentHash,
    });
    recordEvent(policyId, {
      type: "hold_cancelled",
      title: "No drought — payout hold cancelled",
      detail: `${assessment.detail} Hold invoice status: Cancelled. The ${formatRusd(policy.coverRusdBase)} payout escrow was returned to the pool; the premium is not refunded under the demo policy terms.`,
      fiberRef: paymentHash,
      level: "info",
      metadata: {
        ...assessmentMetadata(assessment),
        invoiceStatus: cancelled.status,
        poolPaymentStatus,
      },
    });
    return {
      policy: updated,
      events: listEvents(policyId),
      verdict: assessment,
      alreadyFinalized: false,
    };
  });
}
