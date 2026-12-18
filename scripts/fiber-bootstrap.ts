/**
 * Idempotent Fiber bootstrap for the two local MavunoShield nodes.
 *
 *   npm run fiber:bootstrap
 *     Ensures the pool <-> farmer peers are connected and that there is enough
 *     private RUSD channel capacity to run the demo:
 *       - farmer -> pool (premiums): target 5 RUSD spendable
 *       - pool -> farmer (payout escrow): target 19.5 RUSD spendable
 *
 *   npm run fiber:bootstrap -- --top-up
 *     Raises the payout target to 39 RUSD so two full KES 2,500 policies can be
 *     locked at the same time (19.5 RUSD already covers one). Claim extra RUSD
 *     to the pool CKB address with `tsx scripts/fund-rusd.ts <pool-address> 20`
 *     before running the top-up.
 *
 * Options:
 *   --top-up                 Use the multi-policy payout target (39 RUSD)
 *   --premium-target <RUSD>  Override farmer -> pool spendable target
 *   --payout-target <RUSD>   Override pool -> farmer spendable target
 *
 * Notes:
 *   - Channels are opened one at a time and the script waits for each to reach
 *     ChannelReady before opening the next. Do not open both directions in
 *     parallel between the same peers.
 *   - A new channel keeps a 0.001 RUSD reserve on the funder side, so the
 *     script funds `shortfall + 0.001 RUSD` when topping up.
 *   - This script never moves premium or payout funds; it only opens channels.
 */
import { errorMessage } from "../src/lib/errors";
import {
  RUSD_TYPE_SCRIPT,
  channelStateName,
  getFarmerClient,
  getPoolClient,
  hexToBigInt,
  type FiberClient,
  type FiberNodeInfo,
} from "../src/lib/fiber/client";
import { getFiberStatus } from "../src/lib/fiber/status";
import { formatRusd, formatRusdExact, shortHash } from "../src/lib/format";
import type { FiberStatus } from "../src/lib/types";

const BASE = 100_000_000n;
const CHANNEL_RESERVE_BASE = 100_000n; // 0.001 RUSD observed on one-way UDT channels
const INITIAL_PREMIUM_TARGET_RUSD = 5;
const INITIAL_PAYOUT_TARGET_RUSD = 19.5;
const TOPUP_PAYOUT_TARGET_RUSD = 39;
const CHANNEL_OPEN_TIMEOUT_MS = 150_000;
const PENDING_DRAIN_TIMEOUT_MS = 150_000;

interface Options {
  topUp: boolean;
  premiumTargetBase: bigint;
  payoutTargetBase: bigint;
}

function parseRusdArg(value: string, flag: string): bigint {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`${flag} must be a positive RUSD amount, got "${value}"`);
  }
  return BigInt(Math.round(amount * Number(BASE)));
}

function parseOptions(argv: string[]): Options {
  let topUp = false;
  let premiumTarget: bigint | null = null;
  let payoutTarget: bigint | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--top-up") {
      topUp = true;
    } else if (arg === "--premium-target") {
      premiumTarget = parseRusdArg(argv[++i] ?? "", arg);
    } else if (arg === "--payout-target") {
      payoutTarget = parseRusdArg(argv[++i] ?? "", arg);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: tsx scripts/fiber-bootstrap.ts [--top-up] [--premium-target RUSD] [--payout-target RUSD]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const envPremium = process.env.PREMIUM_TARGET_RUSD;
  const envPayout = process.env.PAYOUT_TARGET_RUSD;
  const defaultPremium = envPremium
    ? parseRusdArg(envPremium, "PREMIUM_TARGET_RUSD")
    : BigInt(INITIAL_PREMIUM_TARGET_RUSD) * BASE;
  const defaultPayout = envPayout
    ? parseRusdArg(envPayout, "PAYOUT_TARGET_RUSD")
    : BigInt(Math.round((topUp ? TOPUP_PAYOUT_TARGET_RUSD : INITIAL_PAYOUT_TARGET_RUSD) * Number(BASE)));

  return {
    topUp,
    premiumTargetBase: premiumTarget ?? defaultPremium,
    payoutTargetBase: payoutTarget ?? defaultPayout,
  };
}

function normPubkey(pubkey: string | null | undefined): string {
  return (pubkey ?? "").replace(/^0x/i, "").toLowerCase();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function peerAddress(info: FiberNodeInfo, fallbackPort: number): string {
  const local = info.addresses?.find((address) => address.includes("127.0.0.1"));
  return local ?? info.addresses?.[0] ?? `/ip4/127.0.0.1/tcp/${fallbackPort}`;
}

async function ensurePeerConnected(params: {
  from: FiberClient;
  fromLabel: string;
  peer: FiberClient;
  peerLabel: string;
  peerAddress: string;
}): Promise<void> {
  const { from, fromLabel, peer, peerLabel, peerAddress } = params;
  const [peerInfo, peers] = await Promise.all([peer.getNodeInfo(), from.listPeers()]);
  const peerPubkey = normPubkey(peerInfo.pubkey);
  const already = peers.some((item) => normPubkey(item.pubkey) === peerPubkey);
  if (already) {
    console.log(`[ok]   ${fromLabel} is already connected to ${peerLabel} (${shortHash(peerInfo.pubkey, 8)})`);
    return;
  }

  try {
    await from.connectPeer({ pubkey: peerInfo.pubkey, address: peerAddress, save: true });
  } catch (error) {
    // A concurrent connect may have completed between list_peers and connect_peer.
    const rechecked = await from.listPeers();
    if (!rechecked.some((item) => normPubkey(item.pubkey) === peerPubkey)) throw error;
  }
  console.log(`[ok]   ${fromLabel} connected to ${peerLabel} at ${peerAddress}`);
}

async function waitForNoPendingChannels(): Promise<void> {
  const pool = getPoolClient();
  const farmer = getFarmerClient();
  const deadline = Date.now() + PENDING_DRAIN_TIMEOUT_MS;
  let logged = false;

  while (true) {
    // node_info's pending_channel_count excludes old failed/closed funding
    // attempts that list_channels({only_pending:true}) still reports.
    const [poolInfo, farmerInfo] = await Promise.all([pool.getNodeInfo(), farmer.getNodeInfo()]);
    const total =
      Number(hexToBigInt(poolInfo.pending_channel_count ?? 0)) +
      Number(hexToBigInt(farmerInfo.pending_channel_count ?? 0));
    if (total === 0) {
      if (logged) console.log("[ok]   Previous channel opening(s) finished.");
      return;
    }
    if (!logged) {
      console.log(
        `[..]   Waiting for ${total} pending channel(s) to finish before opening another...`,
      );
      logged = true;
    }
    if (Date.now() > deadline) {
      throw new Error(
        "A channel has been pending for too long. Check `npm run fiber:status` and the node logs, then rerun the bootstrap.",
      );
    }
    await sleep(1000);
  }
}

interface ChannelPlan {
  role: "premium" | "payout";
  funder: FiberClient;
  funderLabel: "farmer" | "pool";
  acceptor: FiberClient;
  acceptorLabel: "farmer" | "pool";
  funderPubkey: string;
  acceptorPubkey: string;
  acceptorPubkeyFull: string;
  targetBase: bigint;
}

function totalChannelBalance(status: FiberStatus, role: "premium" | "payout"): bigint {
  const perspective = role === "payout" ? "pool" : "farmer";
  return status.channels
    .filter(
      (channel) =>
        channel.role === role && channel.ready && channel.perspective === perspective,
    )
    .reduce((sum, channel) => sum + BigInt(channel.localBalanceBase), 0n);
}

/**
 * Accept a one-way channel from the funder with zero own funding.
 *
 * FNN does not auto-accept these one-way UDT channels (and the acceptor's
 * list_channels does not show the incoming request before it is accepted), so
 * the acceptor must call accept_channel with the temporary channel id returned
 * by open_channel. Retry briefly while the peer message is being processed.
 */
async function acceptOneWayChannel(
  plan: ChannelPlan,
  temporaryChannelId: string,
): Promise<void> {
  const deadline = Date.now() + 15_000;
  let lastError = "no response";
  while (Date.now() < deadline) {
    try {
      const result = await plan.acceptor.acceptChannel({
        temporaryChannelId,
        fundingAmount: 0n,
      });
      console.log(
        `[ok]   ${plan.acceptorLabel} accepted one-way channel temporary=${shortHash(temporaryChannelId, 8)} as ${shortHash(result.channel_id, 8)} with 0 RUSD own funding`,
      );
      return;
    } catch (error) {
      lastError = errorMessage(error);
      const message = lastError.toLowerCase();
      // Already accepted (for example if an operator accepted manually) is fine;
      // the readiness wait below is authoritative.
      if (
        message.includes("already") ||
        message.includes("exist") ||
        message.includes("state") ||
        message.includes("ready")
      ) {
        console.log(`[ok]   ${plan.acceptorLabel} accept_channel: ${lastError} (continuing)`);
        return;
      }
      if (
        message.includes("not found") ||
        message.includes("no channel") ||
        message.includes("cannot find") ||
        message.includes("record") ||
        message.includes("pending") ||
        message.includes("temp")
      ) {
        await sleep(500);
        continue;
      }
      throw error;
    }
  }
  throw new Error(
    `The ${plan.acceptorLabel} node did not accept the ${plan.role} channel (${temporaryChannelId}): ${lastError}`,
  );
}

async function waitForCapacity(
  plan: ChannelPlan,
  previousCapacity: bigint,
  openedBase: bigint,
): Promise<bigint> {
  const deadline = Date.now() + CHANNEL_OPEN_TIMEOUT_MS;
  let lastPrinted = 0;
  while (Date.now() < deadline) {
    const status = await getFiberStatus();
    const current = totalChannelBalance(status, plan.role);
    if (current > previousCapacity && current >= previousCapacity + openedBase - CHANNEL_RESERVE_BASE) {
      return current;
    }
    const elapsed = Date.now();
    if (elapsed - lastPrinted > 5000) {
      console.log(
        `[..]   Waiting for the new ${plan.role} channel to become ChannelReady (${formatRusd(current, {
          decimals: 3,
        })} channel balance so far)...`,
      );
      lastPrinted = elapsed;
    }
    await sleep(1200);
  }

  const finalStatus = await getFiberStatus();
  const notes = finalStatus.notes.length > 0 ? ` ${finalStatus.notes.join(" ")}` : "";
  throw new Error(
    `Timed out waiting for the ${plan.role} channel to become ready.${notes} Check the local FNN logs and \`npm run fiber:status\`.`,
  );
}

async function ensureCapacity(plan: ChannelPlan): Promise<void> {
  const statusBefore = await getFiberStatus();
  const previous = totalChannelBalance(statusBefore, plan.role);
  if (previous >= plan.targetBase) {
    console.log(
      `[ok]   ${plan.role === "premium" ? "Premium" : "Payout"} channel balance ${formatRusdExact(previous)} already meets target ${formatRusdExact(plan.targetBase)}`,
    );
    return;
  }

  await waitForNoPendingChannels();
  const freshStatus = await getFiberStatus();
  const current = totalChannelBalance(freshStatus, plan.role);
  if (current >= plan.targetBase) return;

  const shortfall = plan.targetBase - current;
  // New channels may hold back a small reserve on the funder side; fund a
  // 0.001 RUSD buffer so the channel balance genuinely reaches the target.
  const funding = shortfall + CHANNEL_RESERVE_BASE;

  console.log(
    `[..]   Opening ${plan.role} channel ${plan.funderLabel} -> ${plan.acceptorLabel}: ${formatRusdExact(funding)} (${formatRusdExact(shortfall)} top-up + 0.001 RUSD channel reserve buffer)`,
  );

  let openResult;
  try {
    openResult = await plan.funder.openChannel({
      pubkey: plan.acceptorPubkeyFull,
      funding_amount: funding,
      public: false,
      one_way: true,
      funding_udt_type_script: RUSD_TYPE_SCRIPT,
    });
  } catch (error) {
    throw new Error(
      `Could not open the ${plan.role} channel from the ${plan.funderLabel} node: ${errorMessage(error)}. ` +
        `Check that the ${plan.funderLabel} node has at least ${formatRusdExact(funding)} RUSD on-chain ` +
        "(claim testnet RUSD with scripts/fund-rusd.ts; see README.md).",
    );
  }

  console.log(`[..]   Open request sent: temporary_channel_id ${openResult.temporary_channel_id}`);
  await acceptOneWayChannel(plan, openResult.temporary_channel_id);
  const readyCapacity = await waitForCapacity(plan, current, funding);
  console.log(
    `[ok]   ${plan.role === "premium" ? "Premium" : "Payout"} channel ready — channel balance now ${formatRusdExact(readyCapacity)}`,
  );
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const pool = getPoolClient();
  const farmer = getFarmerClient();

  console.log("MavunoShield Fiber bootstrap (private one-way RUSD channels)");
  console.log(
    `Targets: premiums ${formatRusdExact(options.premiumTargetBase)}, payout escrow ${formatRusdExact(options.payoutTargetBase)}${options.topUp ? " (top-up mode)" : ""}`,
  );

  const [poolInfo, farmerInfo] = await Promise.all([pool.getNodeInfo(), farmer.getNodeInfo()]);
  console.log(`[ok]   Pool node online   v${poolInfo.version}  ${poolInfo.pubkey}`);
  console.log(`[ok]   Farmer node online v${farmerInfo.version}  ${farmerInfo.pubkey}`);
  if (normPubkey(poolInfo.chain_hash) !== normPubkey(farmerInfo.chain_hash)) {
    throw new Error("Pool and farmer nodes report different chain hashes; check their configs.");
  }

  const poolAddress = peerAddress(poolInfo, 8228);
  const farmerAddress = peerAddress(farmerInfo, 8238);

  await ensurePeerConnected({
    from: pool,
    fromLabel: "pool",
    peer: farmer,
    peerLabel: "farmer",
    peerAddress: farmerAddress,
  });
  await ensurePeerConnected({
    from: farmer,
    fromLabel: "farmer",
    peer: pool,
    peerLabel: "pool",
    peerAddress: poolAddress,
  });

  // Re-read pubkeys after connecting so we use the exact values the nodes report.
  const premiumPlan: ChannelPlan = {
    role: "premium",
    funder: farmer,
    funderLabel: "farmer",
    acceptor: pool,
    acceptorLabel: "pool",
    funderPubkey: farmerInfo.pubkey,
    acceptorPubkey: normPubkey(poolInfo.pubkey),
    acceptorPubkeyFull: poolInfo.pubkey,
    targetBase: options.premiumTargetBase,
  };
  const payoutPlan: ChannelPlan = {
    role: "payout",
    funder: pool,
    funderLabel: "pool",
    acceptor: farmer,
    acceptorLabel: "farmer",
    funderPubkey: poolInfo.pubkey,
    acceptorPubkey: normPubkey(farmerInfo.pubkey),
    acceptorPubkeyFull: farmerInfo.pubkey,
    targetBase: options.payoutTargetBase,
  };

  // Open one channel at a time, waiting for ChannelReady between openings.
  await ensureCapacity(premiumPlan);
  await ensureCapacity(payoutPlan);

  const finalStatus = await getFiberStatus();
  const heldPayoutBase = finalStatus.channels
    .filter((channel) => channel.role === "payout")
    .reduce((sum, channel) => sum + BigInt(channel.offeredTlcBase), 0n);
  console.log("");
  console.log(`Premium capacity (available):         ${formatRusdExact(finalStatus.premiumCapacityBase)}`);
  console.log(`Payout liquidity (available):         ${formatRusdExact(finalStatus.payoutLiquidityBase)}`);
  console.log(`Held in open payout TLCs:             ${formatRusdExact(heldPayoutBase)}`);
  console.log(`Farmer RUSD received in payouts:      ${formatRusdExact(finalStatus.farmerPayoutBalanceBase)}`);
  console.log(`Ready channels: premium ${finalStatus.premiumChannelReady ? "yes" : "no"}, payout ${finalStatus.payoutChannelReady ? "yes" : "no"}`);
  if (heldPayoutBase > 0n) {
    console.log("Note: open hold invoices reduce available payout liquidity until settled or cancelled.");
  }
  if (!finalStatus.readyForPolicy) {
    for (const note of finalStatus.notes) console.log(`[warn] ${note}`);
    throw new Error("Fiber is not ready for policies after bootstrap.");
  }
  console.log("");
  console.log(`[ok]   Fiber is ready for policies. Available payout liquidity: ${formatRusd(finalStatus.payoutLiquidityBase, { decimals: 3 })}.`);
}

main().catch((error) => {
  console.error("");
  console.error(`[fail] ${errorMessage(error)}`);
  process.exitCode = 1;
});
