/**
 * Prints live local Fiber node, channel and liquidity status.
 *
 * Usage:
 *   npm run fiber:status
 *   npm run fiber:status -- --json
 *
 * Exits 0 when both nodes are online and private RUSD channels are ready for
 * policies; exits 1 otherwise (so it can gate demo scripts).
 */
import { getFiberStatus } from "../src/lib/fiber/status";
import { formatRusd, formatRusdExact, formatDate, shortHash } from "../src/lib/format";
import { COVER_MAX_KES, getKesPerRusd, kesToRusdBase } from "../src/lib/pricing";

async function main(): Promise<void> {
  const json = process.argv.includes("--json");
  const status = await getFiberStatus();

  if (json) {
    console.log(JSON.stringify(status, null, 2));
    process.exitCode = status.readyForPolicy ? 0 : 1;
    return;
  }

  console.log("MavunoShield Fiber status");
  console.log(`Checked: ${formatDate(status.checkedAt, true)} (Nairobi)`);
  console.log("");

  for (const node of [status.pool, status.farmer]) {
    const role = node.role === "pool" ? "Pool node  " : "Farmer node";
    if (node.online) {
      console.log(
        `${role}: ONLINE   v${node.version ?? "?"}   pubkey ${node.pubkey ?? "?"}   peers ${node.peersCount}   channels ${node.channelCount} (pending ${node.pendingChannelCount})`,
      );
      console.log(
        `             commit ${node.commitHash ?? "?"}   chain ${node.chainHash ? shortHash(node.chainHash, 8) : "?"}`,
      );
    } else {
      console.log(`${role}: OFFLINE  ${node.error ?? "unreachable"}`);
    }
  }

  console.log("");
  if (status.channels.length === 0) {
    console.log("No active Fiber channels found.");
  } else {
    console.log(`Channels (${status.channels.length}):`);
    for (const channel of status.channels) {
      const state = channel.ready ? "READY" : channel.state;
      console.log(
        `  [${channel.role.padEnd(7)}] ${state.padEnd(22)} view=${channel.perspective.padEnd(6)} ${shortHash(channel.channelId, 8)}`,
      );
      console.log(
        `            local ${formatRusdExact(channel.localBalanceBase)} | remote ${formatRusdExact(channel.remoteBalanceBase)} | held TLC offered ${formatRusdExact(channel.offeredTlcBase)} / received ${formatRusdExact(channel.receivedTlcBase)}`,
      );
    }
  }

  console.log("");
  console.log("Liquidity:");
  console.log(`  Premium capacity (available)        : ${formatRusdExact(status.premiumCapacityBase)}`);
  console.log(`  Payout liquidity (available)        : ${formatRusdExact(status.payoutLiquidityBase)}`);
  console.log(`  Farmer RUSD in payout channels      : ${formatRusdExact(status.farmerPayoutBalanceBase)}`);
  console.log(`  Pool RUSD received as premiums      : ${formatRusdExact(status.poolPremiumReceivedBase)}`);
  const fxRate = getKesPerRusd();
  const fullCoverBase = kesToRusdBase(COVER_MAX_KES, fxRate);
  const typicalPremiumBase = kesToRusdBase(195, fxRate);
  const fullPoliciesFundable = BigInt(status.payoutLiquidityBase) / fullCoverBase;
  console.log(
    `  Full KES ${COVER_MAX_KES.toLocaleString("en-US")} payouts fundable now: ${fullPoliciesFundable.toString()} (each needs ${formatRusdExact(fullCoverBase)}; payout liquidity ${formatRusd(status.payoutLiquidityBase, { decimals: 3 })})`,
  );
  console.log(
    `  Premium capacity covers about ${(Number(BigInt(status.premiumCapacityBase)) / Number(typicalPremiumBase)).toFixed(1)} typical premiums (~KES 195 each at KES ${fxRate}/RUSD)`,
  );
  console.log("");
  console.log(
    `Ready for policies: ${status.readyForPolicy ? "YES" : "NO"}  (pool ${status.poolOnline ? "online" : "offline"}, farmer ${status.farmerOnline ? "online" : "offline"}, payout channel ${status.payoutChannelReady ? "yes" : "no"}, premium channel ${status.premiumChannelReady ? "yes" : "no"})`,
  );
  for (const note of status.notes) console.log(`  ! ${note}`);

  process.exitCode = status.readyForPolicy ? 0 : 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
