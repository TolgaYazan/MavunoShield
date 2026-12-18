import type { PolicyStatus } from "./types";

export interface PolicyStatusMeta {
  label: string;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
  description: string;
}

export const POLICY_STATUS_META: Record<PolicyStatus, PolicyStatusMeta> = {
  QUOTED: {
    label: "Quote ready",
    shortLabel: "Quote",
    dotClass: "bg-slate-400",
    badgeClass: "bg-slate-50 text-slate-600 border-slate-200",
    description: "Your quote is ready. Activate it to start cover.",
  },
  ACTIVATING: {
    label: "Setting up",
    shortLabel: "Setting up",
    dotClass: "bg-amber-500 animate-soft-pulse",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    description: "We are setting up your cover. This only takes a moment.",
  },
  LOCKED: {
    label: "Active",
    shortLabel: "Active",
    dotClass: "bg-emerald-500",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    description: "Your cover is active and your payout is protected.",
  },
  PAID_OUT: {
    label: "Paid out",
    shortLabel: "Paid",
    dotClass: "bg-forest-700",
    badgeClass: "bg-forest-800 text-white border-forest-800",
    description: "The dry spell triggered your payout. The money is in your wallet.",
  },
  RETURNED: {
    label: "No payout",
    shortLabel: "No payout",
    dotClass: "bg-sky-500",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    description: "Rainfall reached the trigger, so this cover did not pay out.",
  },
  ACTIVATION_FAILED: {
    label: "Not started",
    shortLabel: "Not started",
    dotClass: "bg-rose-500",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    description: "We could not start this cover. You were not charged.",
  },
  REFUNDED: {
    label: "Refunded",
    shortLabel: "Refunded",
    dotClass: "bg-teal-500",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
    description: "Your premium has been returned to your wallet.",
  },
  REFUND_PENDING: {
    label: "Refund pending",
    shortLabel: "Refund pending",
    dotClass: "bg-orange-500",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    description: "Your refund is being processed.",
  },
  EXPIRED: {
    label: "Ended",
    shortLabel: "Ended",
    dotClass: "bg-stone-500",
    badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
    description: "This cover ended before a rainfall check could be completed.",
  },
};

export function getStatusMeta(status: PolicyStatus): PolicyStatusMeta {
  return POLICY_STATUS_META[status] ?? POLICY_STATUS_META.QUOTED;
}

export const LEDGER_KIND_META: Record<
  string,
  { label: string; icon: "premium" | "payout" | "refund"; sign: "+" | "−" | "" }
> = {
  premium_payment: { label: "Premium paid", icon: "premium", sign: "−" },
  payout: { label: "Drought payout", icon: "payout", sign: "+" },
  premium_refund: { label: "Premium refund", icon: "refund", sign: "+" },
};
