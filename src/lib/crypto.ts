import { createHash, randomBytes } from "node:crypto";

export interface HoldSecret {
  /** 32-byte hex preimage held by the MavunoShield oracle/backend. */
  preimage: string;
  /** sha256(preimage), placed on the farmer node's hold invoice. */
  paymentHash: string;
}

export function sha256Hex(preimageHex: string): string {
  const clean = preimageHex.startsWith("0x") ? preimageHex.slice(2) : preimageHex;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("Preimage must be a 32-byte hex string");
  }
  return `0x${createHash("sha256").update(Buffer.from(clean, "hex")).digest("hex")}`;
}

export function createHoldSecret(): HoldSecret {
  const preimage = `0x${randomBytes(32).toString("hex")}`;
  return { preimage, paymentHash: sha256Hex(preimage) };
}

const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function generatePolicyId(): string {
  const bytes = randomBytes(6);
  let suffix = "";
  for (const byte of bytes) {
    suffix += ID_ALPHABET[byte % ID_ALPHABET.length];
  }
  return `MS-${suffix}`;
}
