/**
 * Clears MavunoShield app data (policies, events, ledger, secrets) for a clean
 * demo. It deliberately does NOT reset the Fiber nodes: channels, on-chain
 * RUSD balances and already-settled payouts are real testnet state.
 *
 * To avoid orphaning locked escrow, the script first cancels every outstanding
 * hold invoice on the farmer node. If any hold cannot be cancelled, it refuses
 * to clear the database unless `--force` is passed.
 *
 * Usage:
 *   npm run demo:reset
 *   npm run demo:reset -- --force
 */
import { closeDb, resolveDbPath } from "../src/lib/db";
import { errorMessage } from "../src/lib/errors";
import { getFarmerClient, type FiberInvoiceStatus } from "../src/lib/fiber/client";
import { getFiberStatus } from "../src/lib/fiber/status";
import { formatRusd } from "../src/lib/format";
import { clearAllData, getPolicySecret, listPolicies } from "../src/lib/policies";
import type { Policy } from "../src/lib/types";

const CANCEL_WAIT_MS = 20_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cancelHeldInvoice(policy: Policy): Promise<{ ok: boolean; message: string }> {
  const secret = getPolicySecret(policy.id);
  if (!secret) {
    return { ok: false, message: `Policy ${policy.id} has no secret/preimage in the database.` };
  }
  const farmer = getFarmerClient();
  const invoice = await farmer.getInvoice(secret.paymentHash);
  const status = invoice.status as FiberInvoiceStatus;

  if (status === "Cancelled" || status === "Expired") {
    return { ok: true, message: `Policy ${policy.id}: hold invoice already ${status}.` };
  }
  if (status === "Paid") {
    return {
      ok: true,
      message: `Policy ${policy.id}: hold invoice is already Paid (payout settled on Fiber); nothing to cancel. Its history will be cleared but the payout stays in the farmer wallet.`,
    };
  }
  if (status !== "Received" && status !== "Open") {
    return { ok: false, message: `Policy ${policy.id}: unexpected hold invoice status ${status}.` };
  }

  await farmer.cancelInvoice(secret.paymentHash);
  const deadline = Date.now() + CANCEL_WAIT_MS;
  let latest = status;
  while (Date.now() < deadline) {
    const current = await farmer.getInvoice(secret.paymentHash);
    latest = current.status;
    if (latest === "Cancelled" || latest === "Expired") {
      return {
        ok: true,
        message: `Policy ${policy.id}: cancelled hold invoice (${latest}); ${formatRusd(policy.coverRusdBase)} escrow returned to the pool.`,
      };
    }
    await sleep(700);
  }
  return {
    ok: false,
    message: `Policy ${policy.id}: hold invoice still ${latest} after cancel (waited ${CANCEL_WAIT_MS / 1000}s).`,
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: npm run demo:reset [-- --force]");
    console.log("Clears app policies/events/ledger; cancels outstanding Fiber hold invoices first.");
    return;
  }
  const unknown = args.filter((arg) => arg !== "--force");
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
  const force = args.includes("--force");

  const policies = listPolicies();
  const locked = policies.filter((policy) => policy.status === "LOCKED");
  const refundPending = policies.filter((policy) => policy.status === "REFUND_PENDING");
  const activating = policies.filter((policy) => policy.status === "ACTIVATING");

  console.log(`Database: ${resolveDbPath()}`);
  console.log(`Policies: ${policies.length} total, ${locked.length} LOCKED`);

  const failures: string[] = [];

  if (activating.length > 0) {
    failures.push(
      `${activating.length} policy(ies) are ACTIVATING: ${activating.map((policy) => policy.id).join(", ")}. Wait for activation to finish before resetting.`,
    );
  }
  if (refundPending.length > 0) {
    failures.push(
      `${refundPending.length} policy(ies) need a manual premium refund check: ${refundPending.map((policy) => policy.id).join(", ")}.`,
    );
  }

  if (locked.length > 0) {
    console.log("");
    console.log("Releasing outstanding hold-invoice escrow on the farmer node...");
    // Quick reachability check so an offline node gives one clear message.
    const status = await getFiberStatus();
    if (!status.farmerOnline) {
      for (const policy of locked) {
        failures.push(
          `Policy ${policy.id}: cannot cancel hold invoice because the farmer Fiber node is offline (${status.farmer.error ?? "unreachable"}).`,
        );
      }
    } else {
      for (const policy of locked) {
        try {
          const result = await cancelHeldInvoice(policy);
          console.log(`  ${result.ok ? "[ok]  " : "[fail]"} ${result.message}`);
          if (!result.ok) failures.push(result.message);
        } catch (error) {
          const message = `Policy ${policy.id}: cancellation failed: ${errorMessage(error)}`;
          console.log(`  [fail] ${message}`);
          failures.push(message);
        }
      }
    }
  }

  if (failures.length > 0) {
    console.log("");
    if (!force) {
      console.error("Refusing to clear the database because cleanup was incomplete:");
      for (const failure of failures) console.error(`  - ${failure}`);
      console.error("");
      console.error("Fix the issue above and rerun, or pass --force to clear app data without cleanup.");
      console.error("With --force, any locked hold invoices remain on-node until settled, cancelled or expired.");
      process.exitCode = 1;
      return;
    }
    console.log("[warn] --force set; clearing the database despite incomplete cleanup:");
    for (const failure of failures) console.log(`  - ${failure}`);
  }

  clearAllData();
  console.log("");
  console.log(`[ok]   Cleared app data (${policies.length} policies, related events and ledger entries).`);
  console.log("       Fiber nodes, channels and on-chain/testnet RUSD balances were NOT reset.");

  const after = await getFiberStatus();
  if (after.online) {
    console.log(
      `       Current Fiber liquidity: payout ${formatRusd(after.payoutLiquidityBase)}, premium capacity ${formatRusd(after.premiumCapacityBase)}.`,
    );
  }
  console.log("       Next: `npm run db:seed` or open /quote in the app.");
}

main()
  .catch((error) => {
    console.error(`[fail] ${errorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
