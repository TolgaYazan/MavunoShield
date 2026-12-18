import { errorMessage } from "../errors";
import type { ChannelView, FiberNodeSummary, FiberStatus } from "../types";
import {
  channelStateName,
  getFarmerClient,
  getPoolClient,
  hexToBigInt,
  isRusdScript,
  type FiberChannel,
  type FiberClient,
  type FiberNodeInfo,
} from "./client";

interface NodeSnapshot {
  summary: FiberNodeSummary;
  channels: FiberChannel[];
}

async function loadNode(
  role: "pool" | "farmer",
  label: string,
  client: FiberClient,
): Promise<NodeSnapshot> {
  try {
    const [info, channels] = await Promise.all([client.getNodeInfo(), client.listChannels()]);
    return {
      summary: summarizeNode(role, label, info),
      channels,
    };
  } catch (error) {
    return {
      summary: {
        role,
        label,
        online: false,
        pubkey: null,
        version: null,
        commitHash: null,
        chainHash: null,
        peersCount: 0,
        channelCount: 0,
        pendingChannelCount: 0,
        error: errorMessage(error),
      },
      channels: [],
    };
  }
}

function summarizeNode(
  role: "pool" | "farmer",
  label: string,
  info: FiberNodeInfo,
): FiberNodeSummary {
  return {
    role,
    label,
    online: true,
    pubkey: info.pubkey ?? null,
    version: info.version ?? null,
    commitHash: info.commit_hash ?? null,
    chainHash: info.chain_hash ?? null,
    peersCount: Number(hexToBigInt(info.peers_count)),
    channelCount: Number(hexToBigInt(info.channel_count)),
    pendingChannelCount: Number(hexToBigInt(info.pending_channel_count ?? 0)),
    error: null,
  };
}

function formatBalance(value: string | undefined): string {
  try {
    return hexToBigInt(value).toString();
  } catch {
    return "0";
  }
}

/**
 * Reads live channel state from both local FNN nodes and normalizes it for the
 * app. Never throws for offline nodes; returns an offline summary instead.
 */
export async function getFiberStatus(): Promise<FiberStatus> {
  const poolClient = getPoolClient();
  const farmerClient = getFarmerClient();
  const [poolSnapshot, farmerSnapshot] = await Promise.all([
    loadNode("pool", "Pool node", poolClient),
    loadNode("farmer", "Farmer node", farmerClient),
  ]);

  const poolPubkey = poolSnapshot.summary.pubkey;
  const farmerPubkey = farmerSnapshot.summary.pubkey;
  const poolChannels = new Map(poolSnapshot.channels.map((channel) => [channel.channel_id, channel]));
  const farmerChannels = new Map(
    farmerSnapshot.channels.map((channel) => [channel.channel_id, channel]),
  );
  const channelIds = new Set<string>([...poolChannels.keys(), ...farmerChannels.keys()]);

  const channels: ChannelView[] = [];
  for (const channelId of channelIds) {
    const poolChannel = poolChannels.get(channelId);
    const farmerChannel = farmerChannels.get(channelId);

    const isPayoutFromPool =
      Boolean(poolChannel) &&
      isRusdScript(poolChannel?.funding_udt_type_script) &&
      Boolean(farmerPubkey) &&
      poolChannel?.pubkey === farmerPubkey &&
      poolChannel?.is_acceptor === false &&
      poolChannel?.is_one_way !== false;

    const isPayoutFromFarmer =
      Boolean(farmerChannel) &&
      isRusdScript(farmerChannel?.funding_udt_type_script) &&
      Boolean(poolPubkey) &&
      farmerChannel?.pubkey === poolPubkey &&
      farmerChannel?.is_acceptor === true;

    const isPremiumFromFarmer =
      Boolean(farmerChannel) &&
      isRusdScript(farmerChannel?.funding_udt_type_script) &&
      Boolean(poolPubkey) &&
      farmerChannel?.pubkey === poolPubkey &&
      farmerChannel?.is_acceptor === false &&
      farmerChannel?.is_one_way !== false;

    const isPremiumFromPool =
      Boolean(poolChannel) &&
      isRusdScript(poolChannel?.funding_udt_type_script) &&
      Boolean(farmerPubkey) &&
      poolChannel?.pubkey === farmerPubkey &&
      poolChannel?.is_acceptor === true;

    let role: ChannelView["role"] = "other";
    if (isPayoutFromPool || isPayoutFromFarmer) role = "payout";
    else if (isPremiumFromFarmer || isPremiumFromPool) role = "premium";

    // Balances are always normalized to one consistent perspective:
    // - payout: pool side (its local balance is available escrow liquidity)
    // - premium: farmer side (its local balance is spendable premium capacity)
    let balanceChannel: FiberChannel | undefined;
    let perspective: ChannelView["perspective"] = "pool";
    if (role === "payout") {
      balanceChannel = poolChannel ?? farmerChannel;
      perspective = poolChannel ? "pool" : "farmer";
    } else if (role === "premium") {
      balanceChannel = farmerChannel ?? poolChannel;
      perspective = farmerChannel ? "farmer" : "pool";
    } else {
      balanceChannel = poolChannel ?? farmerChannel;
      perspective = poolChannel ? "pool" : "farmer";
    }
    if (!balanceChannel) continue;

    const state = channelStateName(balanceChannel.state);
    const enabled = balanceChannel.enabled !== false;
    channels.push({
      channelId: balanceChannel.channel_id,
      peerPubkey: balanceChannel.pubkey,
      role,
      state,
      ready: state === "ChannelReady" && enabled,
      isAcceptor: balanceChannel.is_acceptor,
      isOneWay: balanceChannel.is_one_way !== false,
      localBalanceBase: formatBalance(balanceChannel.local_balance),
      remoteBalanceBase: formatBalance(balanceChannel.remote_balance),
      offeredTlcBase: formatBalance(balanceChannel.offered_tlc_balance),
      receivedTlcBase: formatBalance(balanceChannel.received_tlc_balance),
      fundingOutpoint: balanceChannel.channel_outpoint ?? null,
      createdAt: balanceChannel.created_at ?? null,
      enabled,
      perspective,
    });
  }

  channels.sort((a, b) => {
    const order = { payout: 0, premium: 1, other: 2 } as const;
    if (order[a.role] !== order[b.role]) return order[a.role] - order[b.role];
    return a.channelId.localeCompare(b.channelId);
  });

  const usable = (channel: ChannelView, role: ChannelView["role"]) =>
    channel.role === role && channel.ready && channel.perspective === (role === "payout" ? "pool" : "farmer");

  const payoutChannels = channels.filter((channel) => usable(channel, "payout"));
  const premiumChannels = channels.filter((channel) => usable(channel, "premium"));

  const payoutLiquidity = payoutChannels.reduce(
    (sum, channel) =>
      sum + BigInt(channel.localBalanceBase) - BigInt(channel.offeredTlcBase),
    0n,
  );
  const premiumCapacity = premiumChannels.reduce(
    (sum, channel) =>
      sum + BigInt(channel.localBalanceBase) - BigInt(channel.offeredTlcBase),
    0n,
  );
  // On payout channels the farmer is the receiver, so its balance is the
  // "remote_balance" from the pool's perspective.
  const farmerPayoutBalance = payoutChannels.reduce(
    (sum, channel) => sum + BigInt(channel.remoteBalanceBase),
    0n,
  );
  // On premium channels the pool is the receiver, so its balance is the
  // "remote_balance" from the farmer's perspective.
  const poolPremiumReceived = premiumChannels.reduce(
    (sum, channel) => sum + BigInt(channel.remoteBalanceBase),
    0n,
  );

  const poolOnline = poolSnapshot.summary.online;
  const farmerOnline = farmerSnapshot.summary.online;
  const notes: string[] = [];
  if (!poolOnline) notes.push(`Pool node offline: ${poolSnapshot.summary.error ?? "unreachable"}`);
  if (!farmerOnline) {
    notes.push(`Farmer node offline: ${farmerSnapshot.summary.error ?? "unreachable"}`);
  }
  if (poolOnline && farmerOnline) {
    if (payoutChannels.length === 0) {
      notes.push("No ready private RUSD payout channel (pool → farmer). Run npm run fiber:bootstrap.");
    }
    if (premiumChannels.length === 0) {
      notes.push("No ready private RUSD premium channel (farmer → pool). Run npm run fiber:bootstrap.");
    }
  }

  return {
    online: poolOnline && farmerOnline,
    poolOnline,
    farmerOnline,
    pool: poolSnapshot.summary,
    farmer: farmerSnapshot.summary,
    channels,
    payoutChannelReady: payoutChannels.length > 0,
    premiumChannelReady: premiumChannels.length > 0,
    payoutLiquidityBase: payoutLiquidity.toString(),
    premiumCapacityBase: premiumCapacity.toString(),
    farmerSpendableBase: premiumCapacity.toString(),
    farmerPayoutBalanceBase: farmerPayoutBalance.toString(),
    poolPremiumReceivedBase: poolPremiumReceived.toString(),
    readyForPolicy: poolOnline && farmerOnline && payoutChannels.length > 0 && premiumChannels.length > 0,
    notes,
    checkedAt: new Date().toISOString(),
  };
}
