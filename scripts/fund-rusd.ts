/**
 * Requests testnet RUSD from the public Stable++ faucet account.
 *
 * The Stable++ testnet faucet ships its faucet-account key in its public web
 * bundle because claims are signed client-side. This helper scripts the same
 * claim transaction to an arbitrary testnet address, for bootstrapping only.
 * Never reuse this key on mainnet and never send real assets to it.
 *
 * Usage: tsx scripts/fund-rusd.ts <address> [amountRusd]
 * Key: STABLEPP_FAUCET_PRIVATE_KEY env var, or infra/fnn/nodes/.stablepp-faucet-key
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ccc } from "@ckb-ccc/ccc";
import { Udt } from "@ckb-ccc/udt";

export const RUSD_TYPE_SCRIPT = {
  codeHash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hashType: "type" as const,
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
};

// Type-ID deployment cell whose data is the RUSD script code.
export const RUSD_CODE_OUTPOINT = {
  txHash: "0xed7d65b9ad3d99657e37c4285d585fea8a5fcaf58165d54dacf90243f911548b",
  index: 0,
};

async function main() {
  const [to, amountArg] = process.argv.slice(2);
  if (!to) {
    throw new Error("Usage: tsx scripts/fund-rusd.ts <address> [amountRusd]");
  }
  const amount = ccc.fixedPointFrom(amountArg ?? "20", 8);

  let privateKey = process.env.STABLEPP_FAUCET_PRIVATE_KEY;
  const keyPath = join(process.cwd(), "infra/fnn/nodes/.stablepp-faucet-key");
  if (!privateKey && existsSync(keyPath)) {
    privateKey = readFileSync(keyPath, "utf8").trim();
  }
  if (!privateKey) {
    throw new Error(
      "Missing faucet key: set STABLEPP_FAUCET_PRIVATE_KEY or create infra/fnn/nodes/.stablepp-faucet-key",
    );
  }

  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  await signer.connect();

  const faucetAddress = await signer.getRecommendedAddressObj();
  const recipient = await ccc.Address.fromString(to, client);
  const script = ccc.Script.from(RUSD_TYPE_SCRIPT);
  const udt = new Udt(RUSD_CODE_OUTPOINT, script);

  console.log(`Faucet:    ${faucetAddress.toString()}`);
  console.log(`Recipient: ${recipient.toString()}`);
  console.log(`Amount:    ${amountArg ?? "20"} RUSD (${amount} base units)`);

  const res = await udt.transfer(signer, [{ to: recipient.script, amount }]);
  const tx = await udt.completeBy(res.res, signer);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer);

  const txHash = await signer.sendTransaction(tx);
  console.log(`RUSD claim sent: ${txHash}`);
  console.log(`Explorer: https://pudge.explorer.nervos.org/transaction/${txHash}`);
  // CCC's client keeps transports open; exit explicitly after successful send.
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
