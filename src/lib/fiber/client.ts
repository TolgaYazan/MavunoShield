import { FiberRpcError, FiberUnavailableError, errorMessage } from "../errors";

export type FiberNodeRole = "pool" | "farmer";

export interface FiberScript {
  code_hash: string;
  hash_type: string;
  args: string;
}

/** RUSD testnet UDT on CKB Testnet (from FNN's testnet config). */
export const RUSD_TYPE_SCRIPT: FiberScript = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
};

export const RUSD_SYMBOL = "RUSD";

export const POOL_RPC_URL = process.env.POOL_FIBER_RPC_URL ?? "http://127.0.0.1:8227";
export const FARMER_RPC_URL = process.env.FARMER_FIBER_RPC_URL ?? "http://127.0.0.1:8237";

export function getFiberRpcUrl(role: FiberNodeRole): string {
  return role === "pool" ? POOL_RPC_URL : FARMER_RPC_URL;
}

export function isRusdScript(script: FiberScript | null | undefined): boolean {
  if (!script) return false;
  return (
    script.code_hash?.toLowerCase() === RUSD_TYPE_SCRIPT.code_hash.toLowerCase() &&
    script.args?.toLowerCase() === RUSD_TYPE_SCRIPT.args.toLowerCase()
  );
}

export function hexToBigInt(value: string | number | bigint | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  const trimmed = value.trim();
  if (!trimmed) return 0n;
  if (/^-?0x[0-9a-fA-F]+$/.test(trimmed)) return BigInt(trimmed);
  if (/^-?\d+$/.test(trimmed)) return BigInt(trimmed);
  throw new Error(`Invalid numeric value from Fiber: ${value}`);
}

export function toHexQuantity(value: bigint | number | string): string {
  const big = typeof value === "bigint" ? value : hexToBigInt(value);
  if (big < 0n) throw new Error("Fiber quantity cannot be negative");
  return `0x${big.toString(16)}`;
}

export interface FiberNodeInfo {
  version: string;
  commit_hash: string;
  pubkey: string;
  node_name?: string | null;
  addresses?: string[];
  chain_hash: string;
  peers_count: string | number;
  channel_count: string | number;
  pending_channel_count?: string | number;
  default_funding_lock_script?: FiberScript;
  udt_cfg_infos?: Array<{ name: string; script: FiberScript; auto_accept_amount?: string }>;
}

export interface FiberChannelState {
  state_name: string;
  state_flags?: string;
}

export interface FiberChannel {
  channel_id: string;
  is_public: boolean;
  is_acceptor: boolean;
  is_one_way?: boolean;
  channel_outpoint?: string | null;
  pubkey: string;
  funding_udt_type_script?: FiberScript | null;
  state: FiberChannelState | string;
  local_balance: string;
  offered_tlc_balance?: string;
  remote_balance: string;
  received_tlc_balance?: string;
  pending_tlcs?: unknown[];
  enabled?: boolean;
  tlc_expiry_delta?: string;
  created_at?: string;
  failure_detail?: string | null;
}

export interface FiberPeerInfo {
  pubkey: string;
  address: string;
}

export interface FiberInvoice {
  currency: string;
  amount?: string | null;
  data: {
    timestamp?: string;
    payment_hash: string;
    attrs?: Array<Record<string, unknown>>;
  };
}

export type FiberInvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid" | string;

export interface NewInvoiceResult {
  invoice_address: string;
  invoice: FiberInvoice;
}

export interface GetInvoiceResult extends NewInvoiceResult {
  status: FiberInvoiceStatus;
}

export type FiberPaymentStatus = "Created" | "Inflight" | "Success" | "Failed" | string;

export interface SendPaymentResult {
  payment_hash: string;
  payment_preimage?: string | null;
  status: FiberPaymentStatus;
  created_at?: string;
  last_updated_at?: string;
  failed_error?: string | null;
  fee?: string;
  custom_records?: Record<string, string> | null;
}

export interface OpenChannelResult {
  temporary_channel_id: string;
}

export interface AcceptChannelResult {
  channel_id: string;
}

export interface OpenChannelInput {
  pubkey: string;
  funding_amount: bigint;
  public?: boolean;
  one_way?: boolean;
  funding_udt_type_script?: FiberScript;
  tlc_fee_proportional_millionths?: bigint;
  tlc_expiry_delta?: bigint;
  max_tlc_value_in_flight?: bigint;
  max_tlc_number_in_flight?: bigint;
}

export interface SendPaymentInput {
  target_pubkey?: string;
  amount?: bigint;
  payment_hash?: string;
  invoice?: string;
  keysend?: boolean;
  udt_type_script?: FiberScript;
  custom_records?: Record<string, string>;
  dry_run?: boolean;
}

export interface NewInvoiceInput {
  amount: bigint;
  currency?: "Fibt" | "Fibb" | "Fibt" | string;
  description?: string;
  payment_hash?: string;
  payment_preimage?: string;
  expirySeconds?: number;
  finalExpiryDeltaMs?: number;
  udt_type_script?: FiberScript;
  hash_algorithm?: "sha256" | "ckb_hash";
  allow_mpp?: boolean;
  allow_trampoline_routing?: boolean;
}

interface JsonRpcResponse<T> {
  jsonrpc?: string;
  id?: number;
  result?: T;
  error?: { code?: number; message?: string; data?: unknown };
}

let requestCounter = 0;

function channelStateName(state: FiberChannelState | string | null | undefined): string {
  if (!state) return "Unknown";
  if (typeof state === "string") return state;
  return state.state_name ?? "Unknown";
}

export { channelStateName };

export class FiberClient {
  readonly role: FiberNodeRole;
  readonly baseUrl: string;

  constructor(role: FiberNodeRole, baseUrl = getFiberRpcUrl(role)) {
    this.role = role;
    this.baseUrl = baseUrl;
  }

  async rpc<T>(method: string, params: unknown[] = []): Promise<T> {
    const id = ++requestCounter;
    let response: Response;
    try {
      response = await fetch(this.baseUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const detail =
        name === "TimeoutError" || name === "AbortError"
          ? "request timed out"
          : errorMessage(error);
      throw new FiberUnavailableError(
        `The ${this.role} Fiber node at ${this.baseUrl} is unreachable (${detail}). Is fnn running?`,
      );
    }

    let payload: JsonRpcResponse<T>;
    try {
      payload = (await response.json()) as JsonRpcResponse<T>;
    } catch {
      throw new FiberRpcError(
        `The ${this.role} Fiber node returned an unreadable response (HTTP ${response.status}).`,
        { method },
      );
    }

    if (payload.error) {
      const message =
        typeof payload.error.message === "string"
          ? payload.error.message
          : `Fiber ${method} failed`;
      throw new FiberRpcError(`${this.role} node: ${message}`, {
        method,
        rpcCode: payload.error.code,
        rpcData: payload.error.data,
      });
    }

    if (!response.ok) {
      throw new FiberRpcError(
        `The ${this.role} Fiber node returned HTTP ${response.status} for ${method}.`,
        { method },
      );
    }

    if (!("result" in payload)) {
      throw new FiberRpcError(`The ${this.role} Fiber node returned no result for ${method}.`, {
        method,
      });
    }

    return payload.result as T;
  }

  getNodeInfo(): Promise<FiberNodeInfo> {
    return this.rpc<FiberNodeInfo>("node_info", []);
  }

  async listChannels(): Promise<FiberChannel[]> {
    const result = await this.rpc<{ channels?: FiberChannel[] }>("list_channels", [{}]);
    return result.channels ?? [];
  }

  async listPeers(): Promise<FiberPeerInfo[]> {
    const result = await this.rpc<{ peers?: FiberPeerInfo[] }>("list_peers", []);
    return result.peers ?? [];
  }

  connectPeer(input: { pubkey?: string; address?: string; save?: boolean }): Promise<null> {
    return this.rpc<null>("connect_peer", [
      {
        ...(input.pubkey ? { pubkey: input.pubkey } : {}),
        ...(input.address ? { address: input.address } : {}),
        save: input.save ?? true,
      },
    ]);
  }

  async openChannel(input: OpenChannelInput): Promise<OpenChannelResult> {
    const body: Record<string, unknown> = {
      pubkey: input.pubkey,
      funding_amount: toHexQuantity(input.funding_amount),
      public: input.public ?? false,
      one_way: input.one_way ?? true,
    };
    if (input.funding_udt_type_script) {
      body.funding_udt_type_script = input.funding_udt_type_script;
    }
    if (input.tlc_fee_proportional_millionths !== undefined) {
      body.tlc_fee_proportional_millionths = toHexQuantity(input.tlc_fee_proportional_millionths);
    }
    if (input.tlc_expiry_delta !== undefined) {
      body.tlc_expiry_delta = toHexQuantity(input.tlc_expiry_delta);
    }
    if (input.max_tlc_value_in_flight !== undefined) {
      body.max_tlc_value_in_flight = toHexQuantity(input.max_tlc_value_in_flight);
    }
    if (input.max_tlc_number_in_flight !== undefined) {
      body.max_tlc_number_in_flight = toHexQuantity(input.max_tlc_number_in_flight);
    }
    return this.rpc<OpenChannelResult>("open_channel", [body]);
  }

  acceptChannel(input: {
    temporaryChannelId: string;
    fundingAmount: bigint;
  }): Promise<AcceptChannelResult> {
    return this.rpc<AcceptChannelResult>("accept_channel", [
      {
        temporary_channel_id: input.temporaryChannelId,
        funding_amount: toHexQuantity(input.fundingAmount),
      },
    ]);
  }

  newInvoice(input: NewInvoiceInput): Promise<NewInvoiceResult> {
    const body: Record<string, unknown> = {
      amount: toHexQuantity(input.amount),
      currency: input.currency ?? "Fibt",
    };
    if (input.description !== undefined) body.description = input.description;
    if (input.payment_hash !== undefined) body.payment_hash = input.payment_hash;
    if (input.payment_preimage !== undefined) body.payment_preimage = input.payment_preimage;
    if (input.expirySeconds !== undefined) body.expiry = toHexQuantity(input.expirySeconds);
    if (input.finalExpiryDeltaMs !== undefined) {
      body.final_expiry_delta = toHexQuantity(input.finalExpiryDeltaMs);
    }
    if (input.udt_type_script !== undefined) body.udt_type_script = input.udt_type_script;
    if (input.hash_algorithm !== undefined) body.hash_algorithm = input.hash_algorithm;
    if (input.allow_mpp !== undefined) body.allow_mpp = input.allow_mpp;
    if (input.allow_trampoline_routing !== undefined) {
      body.allow_trampoline_routing = input.allow_trampoline_routing;
    }
    return this.rpc<NewInvoiceResult>("new_invoice", [body]);
  }

  getInvoice(paymentHash: string): Promise<GetInvoiceResult> {
    return this.rpc<GetInvoiceResult>("get_invoice", [{ payment_hash: paymentHash }]);
  }

  settleInvoice(paymentHash: string, paymentPreimage: string): Promise<null> {
    return this.rpc<null>("settle_invoice", [
      { payment_hash: paymentHash, payment_preimage: paymentPreimage },
    ]);
  }

  cancelInvoice(paymentHash: string): Promise<GetInvoiceResult> {
    return this.rpc<GetInvoiceResult>("cancel_invoice", [{ payment_hash: paymentHash }]);
  }

  sendPayment(input: SendPaymentInput): Promise<SendPaymentResult> {
    const body: Record<string, unknown> = {};
    if (input.target_pubkey !== undefined) body.target_pubkey = input.target_pubkey;
    if (input.amount !== undefined) body.amount = toHexQuantity(input.amount);
    if (input.payment_hash !== undefined) body.payment_hash = input.payment_hash;
    if (input.invoice !== undefined) body.invoice = input.invoice;
    if (input.keysend !== undefined) body.keysend = input.keysend;
    if (input.udt_type_script !== undefined) body.udt_type_script = input.udt_type_script;
    if (input.custom_records !== undefined) body.custom_records = input.custom_records;
    if (input.dry_run !== undefined) body.dry_run = input.dry_run;
    return this.rpc<SendPaymentResult>("send_payment", [body]);
  }

  getPayment(paymentHash: string): Promise<SendPaymentResult> {
    return this.rpc<SendPaymentResult>("get_payment", [{ payment_hash: paymentHash }]);
  }
}

export function getPoolClient(): FiberClient {
  return new FiberClient("pool");
}

export function getFarmerClient(): FiberClient {
  return new FiberClient("farmer");
}
