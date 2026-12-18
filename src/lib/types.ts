import type { VerdictAssessment, VerdictKind, VerdictMode } from "./oracle/verdict";

export type PolicyStatus =
  | "QUOTED"
  | "ACTIVATING"
  | "LOCKED"
  | "PAID_OUT"
  | "RETURNED"
  | "ACTIVATION_FAILED"
  | "REFUNDED"
  | "REFUND_PENDING"
  | "EXPIRED";

export type EventLevel = "info" | "success" | "warning" | "error";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  createdAt: string;
}

export interface Policy {
  id: string;
  userId: string | null;
  farmerName: string;
  farmerPhone: string | null;
  county: string;
  ward: string;
  latitude: number;
  longitude: number;
  crop: string;
  coverKes: number;
  premiumKes: number;
  riskMultiplier: number;
  coverRusdBase: string;
  premiumRusdBase: string;
  fxRate: number;
  thresholdMm: number;
  windowDays: number;
  status: PolicyStatus;
  verdict: VerdictKind | null;
  verdictMode: VerdictMode | null;
  rainfallMm: number | null;
  verdictNote: string | null;
  premiumPaymentHash: string | null;
  holdPaymentHash: string | null;
  payoutPaymentHash: string | null;
  createdAt: string;
  activatedAt: string | null;
  settledAt: string | null;
  updatedAt: string;
}

export interface PolicyEvent {
  id: string;
  policyId: string;
  at: string;
  type: string;
  title: string;
  detail: string | null;
  fiberRef: string | null;
  level: EventLevel;
  metadata: Record<string, unknown> | null;
}

export interface LedgerEntry {
  id: string;
  policyId: string | null;
  kind: "premium_payment" | "payout" | "premium_refund" | "escrow_lock" | "escrow_cancel" | string;
  direction: "in" | "out";
  amountBase: string;
  asset: string;
  paymentHash: string | null;
  method: string | null;
  status: string;
  counterparty: string | null;
  memo: string | null;
  createdAt: string;
}

export interface PolicyDetails {
  policy: Policy;
  events: PolicyEvent[];
  ledger: LedgerEntry[];
}

export interface EvaluationResult {
  policy: Policy;
  events: PolicyEvent[];
  verdict: VerdictAssessment;
  alreadyFinalized: boolean;
}

export interface ChannelView {
  channelId: string;
  peerPubkey: string;
  /** payout = pool-funded escrow channel; premium = farmer-funded premium channel. */
  role: "payout" | "premium" | "other";
  state: string;
  ready: boolean;
  isAcceptor: boolean;
  isOneWay: boolean;
  localBalanceBase: string;
  remoteBalanceBase: string;
  offeredTlcBase: string;
  receivedTlcBase: string;
  fundingOutpoint: string | null;
  createdAt: string | null;
  enabled: boolean;
  /** Which node's perspective the balances come from. */
  perspective: "pool" | "farmer";
}

export interface FiberNodeSummary {
  role: "pool" | "farmer";
  label: string;
  online: boolean;
  pubkey: string | null;
  version: string | null;
  commitHash: string | null;
  chainHash: string | null;
  peersCount: number;
  channelCount: number;
  pendingChannelCount: number;
  error: string | null;
}

export interface FiberStatus {
  online: boolean;
  poolOnline: boolean;
  farmerOnline: boolean;
  pool: FiberNodeSummary;
  farmer: FiberNodeSummary;
  channels: ChannelView[];
  payoutChannelReady: boolean;
  premiumChannelReady: boolean;
  /** Sum of pool local balance minus offered TLCs on ready private RUSD payout channels. */
  payoutLiquidityBase: string;
  /** Sum of farmer local balance minus offered TLCs on ready private RUSD premium channels. */
  premiumCapacityBase: string;
  /** Farmer's spendable RUSD for premiums (premium channels). */
  farmerSpendableBase: string;
  /** Farmer's RUSD received/settled in payout channels. */
  farmerPayoutBalanceBase: string;
  /** Pool's RUSD received from premiums. */
  poolPremiumReceivedBase: string;
  readyForPolicy: boolean;
  notes: string[];
  checkedAt: string;
}

export interface DashboardData {
  policies: Policy[];
  activePolicy: Policy | null;
  events: PolicyEvent[];
  stats: {
    totalPolicies: number;
    activePolicies: number;
    settledPolicies: number;
    paidOutBase: string;
    coverAtRiskKes: number;
    totalPremiumKes: number;
  };
}
