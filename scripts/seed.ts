/**
 * Seeds the app database with one clean demo quote.
 *
 *   npm run db:seed              Create a QUOTED draft (no funds move)
 *   npm run db:seed -- --activate  Create and immediately activate it on Fiber
 *
 * Nothing is seeded if the database already has policies. Seeding never fakes
 * payments or weather history: a draft stays QUOTED until it is activated via
 * the real Fiber workflow. Use `npm run demo:reset` for a clean slate.
 */
import { closeDb } from "../src/lib/db";
import { errorMessage } from "../src/lib/errors";
import { PolicyActivationError, activatePolicy } from "../src/lib/fiber/workflows";
import { formatKes, formatRusd } from "../src/lib/format";
import { createQuotedPolicy, listPolicies } from "../src/lib/policies";
import { ensureDemoUser } from "../src/lib/users";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: npm run db:seed [-- --activate]");
    return;
  }
  const unknown = args.filter((arg) => arg !== "--activate");
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
  const shouldActivate = args.includes("--activate");

  const existing = listPolicies();
  if (existing.length > 0) {
    console.log(
      `Database already has ${existing.length} polic${existing.length === 1 ? "y" : "ies"}; nothing seeded.`,
    );
    console.log("Use `npm run demo:reset` first if you want a clean slate.");
    return;
  }

  const demo = ensureDemoUser();
  const policy = createQuotedPolicy({
    userId: demo.id,
    farmerName: demo.name,
    farmerPhone: demo.phone,
    county: "Nakuru",
    ward: "Nakuru Town East",
    crop: "Maize",
    coverKes: 2500,
  });

  console.log("Seeded a demo quote (no funds have moved):");
  console.log(`  Policy:  ${policy.id}`);
  console.log(`  Farmer:  ${policy.farmerName} — ${policy.ward}, ${policy.county}`);
  console.log(`  Cover:   ${formatKes(policy.coverKes)} (${formatRusd(policy.coverRusdBase)})`);
  console.log(
    `  Premium: ${formatKes(policy.premiumKes)} (${formatRusd(policy.premiumRusdBase)}) at KES ${policy.fxRate}/RUSD`,
  );
  console.log(`  Trigger: under ${policy.thresholdMm} mm over ${policy.windowDays} days`);

  if (!shouldActivate) {
    console.log("");
    console.log("Draft only. Open /policies to activate it, or run `npm run db:seed -- --activate` on a clean DB.");
    return;
  }

  console.log("");
  console.log("Activating on Fiber (premium keysend + payout hold invoice)...");
  try {
    const activated = await activatePolicy(policy.id);
    console.log(`[ok]   Policy ${activated.id} is ${activated.status}.`);
    console.log(`       Premium hash: ${activated.premiumPaymentHash ?? "—"}`);
    console.log(`       Hold hash:    ${activated.holdPaymentHash ?? "—"}`);
  } catch (error) {
    if (error instanceof PolicyActivationError) {
      console.error(`[fail] ${error.message}`);
      console.error(`       Policy ${error.policyId} ended in status ${error.refunded ? "REFUNDED" : "check timeline"}.`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

main()
  .catch((error) => {
    console.error(`[fail] ${errorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
