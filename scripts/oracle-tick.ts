/**
 * CLI weather-oracle tick: evaluates every LOCKED policy and executes real
 * Fiber settlement (DROUGHT -> settle_invoice) or cancellation (NO_DROUGHT ->
 * cancel_invoice) for each one.
 *
 * Usage:
 *   npm run oracle:tick
 *       Live mode: Open-Meteo observed rainfall for the last 30 complete days.
 *
 *   npm run oracle:tick -- --mode historical --end-date 2023-02-28
 *       Historical replay: Open-Meteo ERA5 archive for the 30 days ending on
 *       the given date (defaults to 5 days ago, Nairobi).
 *
 *   npm run oracle:tick -- --mode simulated --rainfall-mm 8.4
 *       SIMULATED verdict for a live demo. The rainfall number is operator
 *       supplied and labelled simulated; the Fiber settlement is real RUSD.
 *
 * Other options:
 *   --policy <MS-...>   Evaluate just one LOCKED policy.
 */
import { closeDb } from "../src/lib/db";
import { errorMessage } from "../src/lib/errors";
import { evaluatePolicy, type EvaluatePolicyInput } from "../src/lib/fiber/workflows";
import { formatDate, formatMm, formatRusd } from "../src/lib/format";
import {
  addDays,
  isValidDateString,
  nairobiToday,
} from "../src/lib/oracle/open-meteo";
import { MODE_META, type VerdictMode } from "../src/lib/oracle/verdict";
import { getPolicy, listPolicies } from "../src/lib/policies";

interface CliOptions {
  mode: VerdictMode;
  rainfallMm?: number;
  endDate?: string;
  policyId?: string;
}

function parseArgs(argv: string[]): CliOptions {
  let mode: VerdictMode = "live";
  let rainfallMm: number | undefined;
  let endDate: string | undefined;
  let policyId: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mode") {
      const value = argv[++i];
      if (value !== "live" && value !== "historical" && value !== "simulated") {
        throw new Error(`--mode must be live, historical or simulated (got "${value ?? ""}")`);
      }
      mode = value;
    } else if (arg === "--rainfall-mm") {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error("--rainfall-mm must be a non-negative number");
      }
      rainfallMm = value;
    } else if (arg === "--end-date") {
      endDate = argv[++i];
      if (!endDate || !isValidDateString(endDate)) {
        throw new Error("--end-date must be a valid YYYY-MM-DD date");
      }
    } else if (arg === "--policy") {
      policyId = argv[++i];
      if (!policyId) throw new Error("--policy needs a policy id");
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: npm run oracle:tick -- [--mode live|historical|simulated] [--rainfall-mm N] [--end-date YYYY-MM-DD] [--policy ID]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (mode === "simulated" && rainfallMm === undefined) {
    throw new Error("--mode simulated needs --rainfall-mm <number> (operator-supplied demo rainfall)");
  }
  if (mode === "historical" && !endDate) {
    endDate = addDays(nairobiToday(), -5);
  }
  return { mode, rainfallMm, endDate, policyId };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const modeMeta = MODE_META[options.mode];

  const targets = options.policyId
    ? [getPolicy(options.policyId)].filter((policy): policy is NonNullable<typeof policy> => Boolean(policy))
    : listPolicies({ statuses: ["LOCKED"] });

  if (options.policyId && targets.length === 0) {
    throw new Error(`Policy ${options.policyId} was not found`);
  }

  console.log(`MavunoShield oracle tick — ${modeMeta.label} (${modeMeta.badge})`);
  if (options.mode === "simulated") {
    console.log(`  Rainfall input: ${formatMm(options.rainfallMm ?? 0)} (SIMULATED, not live weather)`);
  } else if (options.mode === "historical") {
    console.log(`  Archive window ends: ${options.endDate} (ERA5 historical replay)`);
  } else {
    console.log("  Source: Open-Meteo observed rainfall, last 30 complete days");
  }
  console.log("");

  const lockedTargets = targets.filter((policy) => policy.status === "LOCKED");
  const skipped = targets.length - lockedTargets.length;
  if (skipped > 0) {
    console.log(`${skipped} selected policy(ies) are not LOCKED and will be skipped.`);
  }
  if (lockedTargets.length === 0) {
    console.log("No LOCKED policies to evaluate. Activate a policy first.");
    return;
  }

  const input: EvaluatePolicyInput = {
    mode: options.mode,
    simulatedRainfallMm: options.rainfallMm,
    endDate: options.endDate,
  };

  let failures = 0;
  for (const policy of lockedTargets) {
    const label = `${policy.id} (${policy.farmerName}, ${policy.ward}, ${formatRusd(policy.coverRusdBase)} cover)`;
    console.log(`> ${label}`);
    try {
      const result = await evaluatePolicy(policy.id, input);
      const assessment = result.verdict;
      const outcome = result.policy.status === "PAID_OUT" ? "PAID_OUT" : "RETURNED";
      console.log(
        `  [ok] ${assessment.headline}: ${formatMm(assessment.rainfallMm)} vs ${assessment.thresholdMm} mm threshold -> ${outcome}${result.alreadyFinalized ? " (reconciled)" : ""}`,
      );
      console.log(`       source: ${assessment.sourceLabel}`);
      if (result.policy.payoutPaymentHash) {
        console.log(`       Fiber payout hash: ${result.policy.payoutPaymentHash}`);
      }
      if (result.policy.status === "RETURNED") {
        console.log("       Hold invoice cancelled; payout escrow returned to pool.");
      }
      if (assessment.simulated) {
        console.log("       NOTE: verdict was SIMULATED for the demo; settlement/cancellation was real on Fiber.");
      }
      console.log(`       Finalized at: ${formatDate(result.policy.settledAt, true)} (Nairobi)`);
    } catch (error) {
      failures += 1;
      console.log(`  [fail] ${errorMessage(error)}`);
    }
    console.log("");
  }

  console.log(
    `Evaluated ${lockedTargets.length} polic${lockedTargets.length === 1 ? "y" : "ies"}: ${lockedTargets.length - failures} ok, ${failures} failed.`,
  );
  if (failures > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`[fail] ${errorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
